"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api/client";
import { useAuth } from "@/lib/context/auth-context";
import { useStore } from "@/lib/context/store-context";
import { useFeatureGate } from "@/lib/hooks/use-feature-gate";
import { queryKeys } from "@/lib/query-keys";
import type { FulfilmentSnapshot, OnlineOrder, OnlineOrderClaim } from "@/lib/types/online-order";
import { OFFLINE_MESSAGE, isNoAnswer, readApiFailure, refusalMessage } from "@/lib/online-orders/claim-messages";
import { completeAndApply, readPendingComplete, resolvePendingComplete } from "@/lib/online-orders/fulfilment";
import { planOnlineOrderSale, type OnlineOrderUnitPick } from "@/lib/online-orders/sale-plan";
import { productUnitTracking } from "@/lib/db/queries/inventory-units-register";
import { findOnlineOrderStockGaps, type OnlineOrderStockGap } from "@/lib/online-orders/stock-gaps";

export const RENEW_EVERY_MS = 60_000;
export const IDLE_AFTER_MS = 5 * 60_000;

export interface HeldClaim {
  token: string;
  saleId: string;
  expiresAt: number;
  holdEndsAt: number;
}

export type FulfilmentPhase =
  | { name: "idle" }
  | { name: "claiming" }
  | { name: "held"; claim: HeldClaim; snapshot: FulfilmentSnapshot | null; gaps: OnlineOrderStockGap[]; connectionLost: boolean; lapsed: boolean; deviceLineIds: string[] }
  | { name: "completing"; claim: HeldClaim }
  | { name: "unknown" }
  | { name: "done" }
  | { name: "refused"; message: string; code?: string };

// Server times shifted onto this device's clock, so a skewed till still lapses when the server does.
export function toLocalClaim(claim: Pick<OnlineOrderClaim, "claim_token" | "fulfilment_sale_id" | "claim_expires_at" | "hold_ends_at" | "server_time">): HeldClaim {
  const skew = Date.parse(claim.server_time) - Date.now();
  return {
    token: claim.claim_token,
    saleId: claim.fulfilment_sale_id,
    expiresAt: Date.parse(claim.claim_expires_at) - (Number.isFinite(skew) ? skew : 0),
    holdEndsAt: Date.parse(claim.hold_ends_at) - (Number.isFinite(skew) ? skew : 0),
  };
}

export function useOnlineOrderFulfilment(order: OnlineOrder | null) {
  const { user } = useAuth();
  const { storeProfile, storeType } = useStore();
  const { canSellWithoutStock } = useFeatureGate();
  const queryClient = useQueryClient();
  const storeId = storeProfile?.id ?? null;
  const userId = user?.id ?? null;
  const [phase, setPhase] = useState<FulfilmentPhase>({ name: "idle" });
  const lastActivity = useRef(0);
  const heldToken = useRef<string | null>(null);
  const plannedOrder = useRef<OnlineOrder | null>(null);

  const refreshLists = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.onlineOrders.list(storeId).queryKey });
    void queryClient.invalidateQueries({ queryKey: queryKeys.onlineOrders.pending(storeId).queryKey });
  }, [queryClient, storeId]);

  const release = useCallback(() => {
    const token = heldToken.current;
    heldToken.current = null;
    if (token && order && storeId) void apiClient.releaseOnlineOrderClaim(order.id, token, storeId).catch(() => undefined);
  }, [order, storeId]);

  const start = useCallback(async (takeover = false) => {
    if (!order || !storeId) return;
    if (!navigator.onLine) return setPhase({ name: "refused", message: OFFLINE_MESSAGE });
    setPhase({ name: "claiming" });

    const earlier = readPendingComplete(storeId);
    if (earlier) {
      const outcome = await resolvePendingComplete(storeId);
      if (outcome?.kind === "unknown") return setPhase({ name: "unknown" });
      if (outcome?.kind === "recorded" && earlier.orderId === order.id) {
        refreshLists();
        return setPhase({ name: "done" });
      }
    }

    try {
      const claim = takeover
        ? await apiClient.takeOverOnlineOrder(order.id, storeId)
        : await apiClient.claimOnlineOrder(order.id, storeId);
      const held = toLocalClaim(claim);
      heldToken.current = held.token;
      const claimedOrder = claim.order ?? order;
      const gaps = await findOnlineOrderStockGaps(claimedOrder);
      const deviceLineIds: string[] = [];
      for (const item of claimedOrder.items) if (await productUnitTracking(item.product_id)) deviceLineIds.push(item.id);
      const snapshot = deviceLineIds.length
        ? null
        : await planOnlineOrderSale({ order: claimedOrder, saleId: held.saleId, storeId, cashierId: userId, recordShortfallAsOwed: canSellWithoutStock, storeType });
      plannedOrder.current = claimedOrder;
      lastActivity.current = Date.now();
      setPhase({ name: "held", claim: held, snapshot, gaps, connectionLost: false, lapsed: false, deviceLineIds });
    } catch (error) {
      const failure = readApiFailure(error);
      setPhase({ name: "refused", code: failure.code, message: isNoAnswer(failure) ? OFFLINE_MESSAGE : refusalMessage(failure) });
    }
  }, [order, storeId, userId, canSellWithoutStock, storeType, refreshLists]);

  const confirm = useCallback(async (unitPicks?: Record<string, OnlineOrderUnitPick[]>) => {
    if (phase.name !== "held" || !order || !storeId || phase.lapsed || phase.connectionLost) return;
    const held = phase;
    setPhase({ name: "completing", claim: held.claim });
    let snapshot = held.snapshot;
    if (!snapshot) {
      try {
        snapshot = await planOnlineOrderSale({ order: plannedOrder.current ?? order, saleId: held.claim.saleId, storeId, cashierId: userId, recordShortfallAsOwed: canSellWithoutStock, storeType, unitPicks });
      } catch (error) {
        setPhase(held);
        throw error;
      }
    }
    const outcome = await completeAndApply(storeId, order.id, held.claim.token, snapshot);
    heldToken.current = null;
    if (outcome.kind === "recorded") {
      refreshLists();
      return setPhase({ name: "done" });
    }
    if (outcome.kind === "unknown") return setPhase({ name: "unknown" });
    refreshLists();
    setPhase({ name: "refused", code: outcome.failure.code, message: outcome.message });
  }, [phase, order, storeId, refreshLists, userId, canSellWithoutStock, storeType]);

  // Online only and server-confirmed: on refusal the till keeps the server's previous set (online-order design 2A).
  const allocate = useCallback(async (unitPicks: Record<string, OnlineOrderUnitPick[]>): Promise<{ ok: true } | { ok: false; message: string; unitId?: string }> => {
    if (phase.name !== "held" || !order || !storeId) return { ok: false, message: "This order isn't held for you." };
    if (!navigator.onLine) return { ok: false, message: OFFLINE_MESSAGE };
    const units = Object.entries(unitPicks).flatMap(([lineId, picks]) => picks.map((p) => ({ online_order_item_id: lineId, inventory_unit_id: p.id, picked_by: p.pickedBy })));
    try {
      await apiClient.allocateOnlineOrderUnits(order.id, phase.claim.token, units, storeId);
      lastActivity.current = Date.now();
      return { ok: true };
    } catch (error) {
      const failure = readApiFailure(error);
      const details = (error as { details?: { inventory_unit_id?: string } }).details;
      if (failure.code === "claim_expired" || failure.code === "claim_lost" || failure.code === "not_pending") {
        heldToken.current = null;
        setPhase({ name: "refused", code: failure.code, message: refusalMessage(failure) });
      }
      return { ok: false, message: isNoAnswer(failure) ? OFFLINE_MESSAGE : refusalMessage(failure), unitId: details?.inventory_unit_id };
    }
  }, [phase, order, storeId]);

  const retryUnknown = useCallback(async () => {
    if (!storeId) return;
    const outcome = await resolvePendingComplete(storeId);
    if (!outcome || outcome.kind === "recorded") {
      refreshLists();
      return setPhase({ name: "done" });
    }
    if (outcome.kind === "refused") setPhase({ name: "refused", code: outcome.failure.code, message: outcome.message });
  }, [storeId, refreshLists]);

  useEffect(() => {
    const touch = () => { lastActivity.current = Date.now(); };
    window.addEventListener("pointerdown", touch);
    window.addEventListener("keydown", touch);
    window.addEventListener("pagehide", release);
    return () => {
      window.removeEventListener("pointerdown", touch);
      window.removeEventListener("keydown", touch);
      window.removeEventListener("pagehide", release);
    };
  }, [release]);

  useEffect(() => () => release(), [release]);

  const heldClaim = phase.name === "held" ? phase.claim : null;
  useEffect(() => {
    if (!heldClaim || !order || !storeId) return;
    const lapse = setTimeout(() => setPhase((p) => (p.name === "held" ? { ...p, lapsed: true } : p)), Math.max(0, heldClaim.expiresAt - Date.now()));
    const renewOnce = async () => {
      if (document.visibilityState === "hidden" || Date.now() - lastActivity.current > IDLE_AFTER_MS) return;
      try {
        const renewed = await apiClient.renewOnlineOrderClaim(order.id, heldClaim.token, storeId);
        const next = toLocalClaim({ ...renewed, claim_token: heldClaim.token, fulfilment_sale_id: heldClaim.saleId });
        setPhase((p) => (p.name === "held" ? { ...p, claim: next, connectionLost: false, lapsed: false } : p));
      } catch (error) {
        const failure = readApiFailure(error);
        if (isNoAnswer(failure)) {
          setPhase((p) => (p.name === "held" ? { ...p, connectionLost: true } : p));
          return;
        }
        heldToken.current = null;
        setPhase({ name: "refused", code: failure.code, message: refusalMessage(failure) });
      }
    };
    const timer = setInterval(() => void renewOnce(), RENEW_EVERY_MS);
    return () => {
      clearTimeout(lapse);
      clearInterval(timer);
    };
  }, [heldClaim, order, storeId]);

  const close = useCallback(() => {
    release();
    setPhase({ name: "idle" });
  }, [release]);

  return { phase, start, confirm, close, retryUnknown, allocate };
}

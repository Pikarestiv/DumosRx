"use client";

import { useState } from "react";
import type { SaleItemDetail, SaleServiceDetail } from "@/lib/types/sale";
import type { ReturnableItem, ReturnableService } from "@/lib/hooks/use-process-return-mutation";
import { getMaxReturnable } from "@/lib/utils/returns-calculations";

export interface ItemSelection {
  selected: boolean;
  quantity: number;
  discardQuantity: number;
  discardReason: string;
}

export interface ServiceSelection {
  selected: boolean;
  quantity: number;
}

export function useReturnSelection(
  saleItems: SaleItemDetail[],
  saleServices: SaleServiceDetail[],
  sessionKey = "",
) {
  const [selectionState, setSelectionState] = useState<{
    key: string;
    items: Map<string, ItemSelection>;
    services: Map<string, ServiceSelection>;
  }>({
    key: sessionKey,
    items: new Map(),
    services: new Map(),
  });

  const selectedItems =
    selectionState.key === sessionKey ? selectionState.items : new Map<string, ItemSelection>();
  const selectedServices =
    selectionState.key === sessionKey ? selectionState.services : new Map<string, ServiceSelection>();

  const setSelectedItems = (
    updater: (prev: Map<string, ItemSelection>) => Map<string, ItemSelection>,
  ) => {
    setSelectionState((prev) => {
      const baseItems = prev.key === sessionKey ? prev.items : new Map<string, ItemSelection>();
      const baseServices =
        prev.key === sessionKey ? prev.services : new Map<string, ServiceSelection>();
      return {
        key: sessionKey,
        items: updater(baseItems),
        services: baseServices,
      };
    });
  };

  const setSelectedServices = (
    updater: (prev: Map<string, ServiceSelection>) => Map<string, ServiceSelection>,
  ) => {
    setSelectionState((prev) => {
      const baseItems = prev.key === sessionKey ? prev.items : new Map<string, ItemSelection>();
      const baseServices =
        prev.key === sessionKey ? prev.services : new Map<string, ServiceSelection>();
      return {
        key: sessionKey,
        items: baseItems,
        services: updater(baseServices),
      };
    });
  };

  const resetSelection = () => {
    setSelectionState({
      key: sessionKey,
      items: new Map(),
      services: new Map(),
    });
  };

  const handleToggleItem = (itemId: string, maxQty: number, includeChildren = false) => {
    setSelectedItems((prev) => {
      const next = new Map(prev);
      const current = next.get(itemId);
      const nextSelected = !current?.selected;
      next.set(itemId, {
        selected: nextSelected,
        quantity: current?.quantity || maxQty,
        discardQuantity: current?.discardQuantity ?? 0,
        discardReason: current?.discardReason ?? "Damaged / Broken",
      });
      if (includeChildren) {
        for (const child of saleItems) {
          if (child.parent_line_id !== itemId) continue;
          const childMax = getMaxReturnable(child);
          if (childMax <= 0) continue;
          const childCur = next.get(child.id);
          next.set(child.id, {
            selected: nextSelected,
            quantity: childCur?.quantity || childMax,
            discardQuantity: childCur?.discardQuantity ?? 0,
            discardReason: childCur?.discardReason ?? "Damaged / Broken",
          });
        }
      }
      return next;
    });
  };

  const handleQtyChange = (itemId: string, qty: number, maxQty: number) => {
    const validQty = Math.min(Math.max(1, typeof qty === "number" && !isNaN(qty) ? qty : 1), maxQty);
    setSelectedItems((prev) => {
      const next = new Map(prev);
      const current = next.get(itemId);
      next.set(itemId, {
        selected: true,
        quantity: validQty,
        discardQuantity: Math.min(current?.discardQuantity ?? 0, validQty),
        discardReason: current?.discardReason ?? "Damaged / Broken",
      });
      return next;
    });
  };

  const handleDiscardQtyChange = (itemId: string, discardQty: number) => {
    setSelectedItems((prev) => {
      const next = new Map(prev);
      const current = next.get(itemId);
      const returnQty = current?.quantity ?? 1;
      next.set(itemId, {
        selected: true,
        quantity: returnQty,
        discardQuantity: Math.min(Math.max(0, discardQty), returnQty),
        discardReason: current?.discardReason ?? "Damaged / Broken",
      });
      return next;
    });
  };

  const handleDiscardReasonChange = (itemId: string, discardReason: string) => {
    setSelectedItems((prev) => {
      const next = new Map(prev);
      const current = next.get(itemId);
      if (!current) return prev;
      next.set(itemId, { ...current, discardReason });
      return next;
    });
  };

  const handleToggleService = (serviceId: string, maxQty: number) => {
    setSelectedServices((prev) => {
      const next = new Map(prev);
      const cur = next.get(serviceId);
      next.set(serviceId, { selected: !cur?.selected, quantity: cur?.quantity || maxQty });
      return next;
    });
  };

  const handleServiceQtyChange = (serviceId: string, qty: number, maxQty: number) => {
    const validQty = Math.min(Math.max(1, typeof qty === "number" && !isNaN(qty) ? qty : 1), maxQty);
    setSelectedServices((prev) => {
      const next = new Map(prev);
      next.set(serviceId, { selected: true, quantity: validQty });
      return next;
    });
  };

  const itemsToReturn: ReturnableItem[] = Array.from(selectedItems.entries()).flatMap(
    ([id, val]): ReturnableItem[] => {
      if (!val.selected) return [];
      const match = saleItems?.find((si) => si.id === id);
      if (!match) return [];
      const maxReturnable = getMaxReturnable(match);
      if (maxReturnable <= 0) return [];
      const returnQuantity = Math.min(val.quantity, maxReturnable);
      return [
        {
          ...match,
          returnQuantity,
          discardQuantity: Math.min(val.discardQuantity, returnQuantity),
          discardReason: val.discardReason,
        },
      ];
    },
  );

  const servicesToReturn: ReturnableService[] = Array.from(selectedServices.entries()).flatMap(
    ([id, val]): ReturnableService[] => {
      if (!val.selected) return [];
      const s = saleServices.find((ss) => ss.id === id);
      const maxReturnable = s ? Math.max(0, (s.quantity || 1) - (s.returned_quantity || 0)) : 0;
      if (!s || maxReturnable <= 0) return [];
      return [
        {
          id,
          saleServiceId: id,
          serviceId: s.service_id || null,
          serviceName: s.service_name || s.name || "Service",
          quantity: s.quantity || 1,
          returnQuantity: Math.min(val.quantity, maxReturnable),
          unitPrice: s.unit_price || 0,
        },
      ];
    },
  );

  return {
    selectedItems,
    selectedServices,
    handleToggleItem,
    handleQtyChange,
    handleDiscardQtyChange,
    handleDiscardReasonChange,
    handleToggleService,
    handleServiceQtyChange,
    resetSelection,
    itemsToReturn,
    servicesToReturn,
  };
}


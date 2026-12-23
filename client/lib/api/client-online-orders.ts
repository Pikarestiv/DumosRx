import { UnitsApiClient } from "./client-units";
import { syncHeaders } from "./sync-headers";
import type {
  FulfilmentSnapshot,
  OnlineOrder,
  OnlineOrderClaim,
  OnlineOrdersResponse,
} from "@/lib/types/online-order";

export interface DuplicateSaleEntry {
  sale_id: string;
  online_order_id: string;
  device_label: string | null;
  detected_at: string;
}

const path = (orderId: string, action: string) => `/app/online-orders/${encodeURIComponent(orderId)}/${action}`;

// Every call names the active store and till (syncHeaders), so the server scopes, attributes and gates it.
export class OnlineOrdersApiClient extends UnitsApiClient {
  private postOnline<T>(endpoint: string, body: Record<string, unknown> = {}, storeId?: string | null, keepalive = false) {
    return this.request<T>(endpoint, {
      method: "POST",
      headers: syncHeaders(storeId),
      body: JSON.stringify(body),
      ...(keepalive ? { keepalive: true, suppressErrorReport: true } : {}),
    });
  }

  async getOnlineOrders(storeId?: string | null, status?: "pending") {
    const query = status ? `?status=${status}` : "";
    return this.request<OnlineOrdersResponse>(`/app/online-orders${query}`, { headers: syncHeaders(storeId) });
  }

  async markOnlineOrderReady(id: string, storeId?: string | null) {
    return this.postOnline<{ order: OnlineOrder; emailed: boolean }>(path(id, "ready"), {}, storeId);
  }

  async claimOnlineOrder(id: string, storeId?: string | null) {
    return this.postOnline<OnlineOrderClaim>(path(id, "claim"), {}, storeId);
  }

  async takeOverOnlineOrder(id: string, storeId?: string | null) {
    return this.postOnline<OnlineOrderClaim>(path(id, "claim/takeover"), {}, storeId);
  }

  async renewOnlineOrderClaim(id: string, claimToken: string, storeId?: string | null) {
    return this.postOnline<{ claim_expires_at: string; hold_ends_at: string; server_time: string }>(
      path(id, "claim/renew"), { claim_token: claimToken }, storeId,
    );
  }

  async allocateOnlineOrderUnits(id: string, claimToken: string, units: { online_order_item_id: string; inventory_unit_id: string; picked_by: string }[], storeId?: string | null) {
    return this.postOnline<{ inventory_unit_ids: string[] }>(path(id, "claim/allocate"), { claim_token: claimToken, units }, storeId);
  }

  async releaseOnlineOrderClaim(id: string, claimToken: string, storeId?: string | null) {
    return this.postOnline<{ released: boolean }>(path(id, "claim/release"), { claim_token: claimToken }, storeId, true);
  }

  async completeOnlineOrder(id: string, claimToken: string, snapshot: FulfilmentSnapshot, storeId?: string | null) {
    return this.postOnline<{ order: OnlineOrder; snapshot: FulfilmentSnapshot; replayed: boolean }>(
      path(id, "complete"), { claim_token: claimToken, payment_confirmed: true, snapshot }, storeId,
    );
  }

  async cancelOnlineOrder(id: string, storeId?: string | null, claimToken?: string) {
    return this.postOnline<{ order: OnlineOrder }>(path(id, "cancel"), claimToken ? { claim_token: claimToken } : {}, storeId);
  }

  async recoverOnlineOrderSale(id: string, storeId?: string | null) {
    return this.postOnline<{ snapshot: FulfilmentSnapshot }>(path(id, "recover"), {}, storeId);
  }

  async resumeOnlineOrderSale(id: string, storeId?: string | null) {
    return this.postOnline<{ snapshot: FulfilmentSnapshot }>(path(id, "resume"), {}, storeId);
  }

  async getDuplicateOnlineSales(storeId?: string | null) {
    return this.request<{ duplicates: DuplicateSaleEntry[] }>("/app/online-orders/duplicate-sales", { headers: syncHeaders(storeId) });
  }

  async verifyDuplicateOnlineSale(saleId: string, storeId?: string | null) {
    return this.postOnline<{ sale_id: string; online_order_id: string; refused_ids: Record<string, string[]> }>(
      `/app/online-orders/duplicate-sales/${encodeURIComponent(saleId)}/verify`, {}, storeId,
    );
  }

  async reportDuplicateOnlineSaleRepaired(saleId: string, rowCounts: Record<string, number>, storeId?: string | null) {
    return this.postOnline<{ repaired_at: string }>(
      `/app/online-orders/duplicate-sales/${encodeURIComponent(saleId)}/repaired`, { row_counts: rowCounts }, storeId,
    );
  }
}

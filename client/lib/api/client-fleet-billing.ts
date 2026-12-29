import { OnlineOrdersApiClient } from "./client-online-orders";
import type {
  StoreOption,
  FleetStore,
  FleetStorePayload,
  FleetStats,
  WidgetSnapshotResponse,
  BranchesTodayResponse,
} from "@/lib/types/store";
import type {
  SubscriptionStatus,
  PaymentPayload,
  PaymentResponse,
  ReferralStats,
  CouponValidationResponse,
  BillingTransaction,
} from "@/lib/types/subscription-plans";

// Fleet (multi-store management), subscription/billing, notifications, online orders, and account-deletion endpoints — split out from ApiClien…
// Rationale: docs/CLIENT_LIB_COMMENTS.md#api-client-fleet-billing-ts-L13
export class FleetBillingApiClient extends OnlineOrdersApiClient {
  // Stores
  async getStores(token?: string) {
    return this.request<StoreOption[]>("/stores", token ? { headers: { Authorization: `Bearer ${token}` } } : {});
  }

  async getPaymentBanks(storeId: string, country: string) {
    return this.request<{ banks: { name: string; code: string }[] }>(
      `/stores/${storeId}/payment-banks?country=${encodeURIComponent(country)}`,
    );
  }

  async resolvePaymentAccount(
    storeId: string,
    payload: { account_number: string; bank_code: string; country: string },
  ) {
    return this.request<{ account_name: string | null; verifiable: boolean }>(
      `/stores/${storeId}/payment-account/resolve`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  }

  // confirmed_unverifiable is only accepted for a country the resolve
  // endpoint reports as verifiable: false (see client/AGENTS.md).
  async createPaymentAccount(
    storeId: string,
    payload: { account_number: string; bank_code: string; country: string; confirmed_unverifiable?: boolean },
  ) {
    return this.request<{ message: string }>(`/stores/${storeId}/payment-account`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  async createStore(payload: FleetStorePayload) {
    return this.request<{ message: string; store: FleetStore }>("/stores", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  async updateStore(id: string, payload: FleetStorePayload) {
    return this.request<{ message: string; store: FleetStore }>(`/stores/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  }

  async deleteStore(id: string) {
    return this.request<{ message: string }>(`/stores/${id}`, {
      method: "DELETE",
    });
  }

  async getFleetStats() {
    return this.request<FleetStats>("/dashboard/stats");
  }

  async getWidgetSnapshot() {
    return this.request<WidgetSnapshotResponse>("/dashboard/widget-snapshot");
  }

  async getBranchesToday() {
    return this.request<BranchesTodayResponse>("/dashboard/branches-today");
  }

  async getAccountManager() {
    return this.request<{
      data: { id: string; name: string; email: string; phone: string | null } | null;
    }>("/account-manager");
  }

  async sendEndOfDaySummary() {
    return this.request<{ message: string }>("/dashboard/send-summary", {
      method: "POST",
    });
  }

  // Subscription & Billing
  async getSubscriptionStatus() {
    return this.request<SubscriptionStatus>("/subscription/status");
  }

  async pay(payload: PaymentPayload) {
    return this.request<PaymentResponse>("/subscription/pay", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  async getReferralStats() {
    return this.request<ReferralStats>("/subscription/referral-stats");
  }

  async validateCoupon(payload: { code: string; plan_name?: string; interval?: string }) {
    return this.request<CouponValidationResponse>("/subscription/validate-coupon", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  async verifyPayment(reference: string) {
    return this.request<{ success: boolean; message?: string }>("/subscription/verify", {
      method: "POST",
      body: JSON.stringify({ reference }),
    });
  }

  async getBillingHistory() {
    return this.request<{ transactions: BillingTransaction[] }>("/subscription/billing-history");
  }

  // Notifications
  async getNotifications() {
    return this.request<unknown>("/alerts");
  }

  async markNotificationRead(id: string) {
    return this.request<unknown>(`/alerts/${id}/read`, {
      method: "POST",
    });
  }

  async markAllNotificationsRead() {
    return this.request<unknown>("/alerts/read-all", {
      method: "POST",
    });
  }

  // Danger zone
  async resetData(type: string, password: string) {
    return this.request<{ message: string }>("/dashboard/reset", {
      method: "POST",
      body: JSON.stringify({ type, password }),
    });
  }

  async requestAccountDeletion(payload: { reason: string; password: string }) {
    return this.request<{ message: string }>("/profile/request-deletion", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  async cancelAccountDeletion() {
    return this.request<{ message: string }>("/profile/cancel-deletion", {
      method: "POST",
    });
  }
}

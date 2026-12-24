import { useQuery, useMutation, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { webApiClient } from "./client";
import { useScopedKey } from "./query-scope";
import { useAdminStore } from "@/lib/store/use-admin-store";
import type {
  AdminSummary,
  AdminHealth,
  AdminErrors,
  PaginatedResponse,
  AdminStoreSummary,
  AdminStoreListMeta,
  RegisteredStoreSummary,
  AdminStoreBillingHistory,
  AdminStoreDetail,
  AdminStoreProfileUpdate,
} from "@/lib/types/admin";

import { storeListApiQuery, type StoreListFilters } from "@/lib/admin/store-list-filters";

export * from "./admin-hooks-store-lifecycle";

export const useAdminSummary = (options?: { enabled?: boolean }) => {
  return useQuery({
    queryKey: useScopedKey(["admin-summary"]),
    // Timed, because the admin header's "Cloud API: Nms" badge needs a real
    // round-trip measurement. This is the one request every admin page makes
    // (and it refetches as it goes stale), so it doubles as the ping instead
    // of adding a dedicated health poll.
    queryFn: async () => {
      const startedAt = performance.now();
      const data = await webApiClient.request<AdminSummary>("admin/summary");
      useAdminStore.getState().setLatency(Math.round(performance.now() - startedAt));
      return data;
    },
    staleTime: 5 * 60 * 1000, // 5 minutes
    ...options,
  });
};

export interface AdminStoresResponse {
  data: AdminStoreSummary[];
  meta?: AdminStoreListMeta;
  stock_value_by_currency?: Record<string, number>;
}

export const useAdminStores = (filters: Partial<StoreListFilters> = {}) => {
  const query = storeListApiQuery(filters).toString();

  return useQuery({
    queryKey: useScopedKey(["admin-stores", query]),
    queryFn: () => webApiClient.request<AdminStoresResponse>(`admin/stores?${query}`),
    placeholderData: keepPreviousData,
    staleTime: 30 * 1000,
  });
};

/** The scoped store list platform_admin/agent get in place of the fleet view
 * (which is super_admin-only server-side): the stores this caller registered. */
export const useMyRegisteredStores = (page = 1, search = "") => {
  const query = new URLSearchParams({ page: String(page) });
  if (search) query.set("search", search);

  return useQuery({
    queryKey: useScopedKey(["admin-my-registered-stores", page, search]),
    queryFn: () =>
      webApiClient.request<PaginatedResponse<RegisteredStoreSummary>>(
        `admin/stores/registered-by-me?${query.toString()}`,
      ),
    placeholderData: keepPreviousData,
    staleTime: 30 * 1000,
  });
};

// Backs the Store Details page (/admin/stores/details?id=...). Far more than
// the fleet-list row carries; the store's staff list is a separate call
// (useStoreStaff) so the owner profile dialog can reuse the same one.
export const useAdminStoreDetail = (storeId: string | null) => {
  return useQuery({
    queryKey: useScopedKey(["admin-store-detail", storeId]),
    queryFn: () => webApiClient.request<AdminStoreDetail>(`admin/stores/${storeId}`),
    enabled: !!storeId,
  });
};

// Admin-scoped equivalent of the store-owner-self-service
// `subscription/billing-history` endpoint, which is unusable here since it's
// scoped to the currently-authenticated user, not an arbitrary store an
// admin is viewing. See AdminController::billingHistory /
// AdminService::getBillingHistoryForStore.
export const useAdminStoreBillingHistory = (storeId: string | null) => {
  return useQuery({
    queryKey: useScopedKey(["admin-store-billing-history", storeId]),
    queryFn: () =>
      webApiClient.request<AdminStoreBillingHistory>(
        `admin/stores/${storeId}/billing-history`,
      ),
    enabled: !!storeId,
  });
};

export interface AccountManagerCandidate {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: string;
}

export const useAccountManagerCandidates = (options?: { enabled?: boolean }) => {
  return useQuery({
    queryKey: useScopedKey(["account-manager-candidates"]),
    queryFn: () =>
      webApiClient.request<{ data: AccountManagerCandidate[] }>("admin/account-managers"),
    staleTime: 5 * 60 * 1000,
    ...options,
  });
};

export const useUpdateAccountManagerMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ storeId, accountManagerId }: { storeId: string; accountManagerId: string | null }) =>
      webApiClient.request<unknown>(`admin/stores/${storeId}/account-manager`, {
        method: "PUT",
        body: { account_manager_id: accountManagerId },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin-stores"] });
    },
  });
};

export const useUpdateAdminStoreProfileMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ storeId, payload }: { storeId: string; payload: AdminStoreProfileUpdate }) =>
      webApiClient.request<unknown>(`admin/stores/${storeId}`, {
        method: "PUT",
        body: payload,
      }),
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({ queryKey: ["admin-store-detail", variables.storeId] });
      void queryClient.invalidateQueries({ queryKey: ["admin-store-detail"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-stores"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-my-registered-stores"] });
    },
  });
};

export const useAdminHealth = () => {
  return useQuery({
    queryKey: useScopedKey(["admin-health"]),
    queryFn: () => webApiClient.request<AdminHealth>("admin/health"),
    refetchInterval: 30000, // Every 30 seconds
  });
};

export const useAdminErrors = () => {
  return useQuery({
    queryKey: useScopedKey(["admin-errors"]),
    queryFn: () => webApiClient.request<AdminErrors>("admin/errors"),
    refetchInterval: 60000, // Every minute: Sentry issue counts don't need 30s freshness
  });
};

export const useImpersonateStoreMutation = () => {
  return useMutation({
    mutationFn: (id: string) => webApiClient.impersonateStore(id),
  });
};

export const useStoreDemoLinkMutation = () =>
  useMutation({
    mutationFn: ({ id, regenerate }: { id: string; regenerate: boolean }) =>
      webApiClient.request<{ key: string }>(`admin/stores/${id}/demo-link`, { method: "POST", body: { regenerate } }),
  });

export const useStoreOnboardingLinkMutation = () =>
  useMutation({
    mutationFn: (id: string) =>
      webApiClient.request<{ key: string; expires_in: number }>(`admin/stores/${id}/onboarding-link`, { method: "POST" }),
  });

export const useRestoreSessionMutation = () => {
  return useMutation({
    mutationFn: (token: string) => webApiClient.restoreSession(token),
  });
};

// Store Hooks
export const useCreateStoreMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      webApiClient.request<unknown>("admin/stores", {
        method: "POST",
        body: payload,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin-stores"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-summary"] });
    },
  });
};

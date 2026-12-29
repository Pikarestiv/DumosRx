import { useQuery, useMutation, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { webApiClient } from "./client";
import { useScopedKey } from "./query-scope";
import { useAdminStore } from "@/lib/store/use-admin-store";
import type {
  AdminSummary,
  AdminHealth,
  AdminErrors,
  AdminProductsResponse,
  PaginatedResponse,
  AdminStoreSummary,
  RegisteredStoreSummary,
  AdminStoreBillingHistory,
  AdminStoreDetail,
  AdminStoreProfileUpdate,
} from "@/lib/types/admin";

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

export type AdminStoresArchivedScope = "active" | "only" | "all";

/** The fleet list, plus the platform-wide stock value roll-up. The roll-up is
 * super_admin-only server-side, so it is absent (not zero) for every other
 * caller — see laravel-server/AGENTS.md. */
export interface AdminStoresResponse extends PaginatedResponse<AdminStoreSummary> {
  stock_value_by_currency?: Record<string, number>;
}

export const useAdminStores = (
  page = 1,
  search = "",
  status = "",
  plan = "",
  archived: AdminStoresArchivedScope = "active",
) => {
  const query = new URLSearchParams({ page: String(page) });
  if (search) query.set("search", search);
  if (status) query.set("status", status);
  if (plan) query.set("plan", plan);
  if (archived !== "active") query.set("archived", archived);

  return useQuery({
    queryKey: useScopedKey(["admin-stores", page, search, status, plan, archived]),
    queryFn: () =>
      webApiClient.request<AdminStoresResponse>(`admin/stores?${query.toString()}`),
    // The previous page's rows stay on screen while a debounced keystroke's
    // query resolves, so the table never collapses to a skeleton mid-typing.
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

export const useAccountManagerCandidates = () => {
  return useQuery({
    queryKey: useScopedKey(["account-manager-candidates"]),
    queryFn: () =>
      webApiClient.request<{ data: AccountManagerCandidate[] }>("admin/account-managers"),
    staleTime: 5 * 60 * 1000,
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

export const useAdminProducts = (page = 1, search = "", category = "") => {
  return useQuery({
    queryKey: useScopedKey(["admin-products", page, search, category]),
    queryFn: () => webApiClient.request<AdminProductsResponse>(`admin/products?page=${page}${search ? `&search=${encodeURIComponent(search)}` : ""}${category ? `&category=${encodeURIComponent(category)}` : ""}`),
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

export const useStandardizeProductsMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => webApiClient.request<{ message: string }>("admin/products/standardize", { method: "POST" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin-products"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-summary"] });
    },
  });
};

export const useImpersonateStoreMutation = () => {
  return useMutation({
    mutationFn: (id: string) => webApiClient.impersonateStore(id),
  });
};

export const useStoreDemoLinkMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, regenerate = false, slug }: { id: string; regenerate?: boolean; slug?: string | null }) =>
      webApiClient.request<{ key: string; slug: string | null }>(`admin/stores/${id}/demo-link`, {
        method: "POST",
        body: slug === undefined ? { regenerate } : { regenerate, slug },
      }),
    onSuccess: (_data, variables) => {
      if (variables.slug !== undefined) void queryClient.invalidateQueries({ queryKey: ["admin-stores"] });
    },
  });
};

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

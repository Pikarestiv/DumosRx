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
    queryFn: async () => {
      const startedAt = performance.now();
      const data = await webApiClient.request<AdminSummary>("admin/summary");
      useAdminStore.getState().setLatency(Math.round(performance.now() - startedAt));
      return data;
    },
    staleTime: 5 * 60 * 1000,
    ...options,
  });
};

export interface AdminStoresResponse {
  data: AdminStoreSummary[];
  meta?: AdminStoreListMeta;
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

export const useAdminStoreDetail = (storeId: string | null) => {
  return useQuery({
    queryKey: useScopedKey(["admin-store-detail", storeId]),
    queryFn: () => webApiClient.request<AdminStoreDetail>(`admin/stores/${storeId}`),
    enabled: !!storeId,
  });
};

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
    refetchInterval: 30000,
  });
};

export const useAdminErrors = () => {
  return useQuery({
    queryKey: useScopedKey(["admin-errors"]),
    queryFn: () => webApiClient.request<AdminErrors>("admin/errors"),
    refetchInterval: 60000,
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
      if (variables.slug !== undefined) void queryClient.invalidateQueries({ queryKey: ["admin-store-demo-slug", variables.id] });
    },
  });
};

export const useStoreDemoSlug = (id: string | null) =>
  useQuery({
    queryKey: useScopedKey(["admin-store-demo-slug", id]),
    queryFn: () => webApiClient.request<{ slug: string | null }>(`admin/stores/${id}/demo-link`),
    enabled: id !== null,
    staleTime: 0,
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

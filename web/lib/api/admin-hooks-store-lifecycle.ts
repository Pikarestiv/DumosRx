import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { webApiClient } from "./client";
import type { ActivatePlanInput } from "./admin-hooks-plan-schedule";
import type { RestoreStoreResult } from "@/lib/types/admin";

export const useSuspendStoreMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      webApiClient.request<unknown>(`admin/stores/${id}/suspend`, {
        method: "POST",
        body: { reason }
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin-stores"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-summary"] });
    },
  });
};

export const useUnsuspendStoreMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      webApiClient.request<unknown>(`admin/stores/${id}/unsuspend`, { method: "POST" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin-stores"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-summary"] });
    },
  });
};

export const useMarkStoreDemoMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      webApiClient.request<unknown>(`admin/stores/${id}/mark-demo`, { method: "POST" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin-stores"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-summary"] });
    },
  });
};

export const useUnmarkStoreDemoMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      webApiClient.request<unknown>(`admin/stores/${id}/unmark-demo`, { method: "POST" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin-stores"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-summary"] });
    },
  });
};

export const useSetStoreStorefrontMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, enabled, storeSlug }: { id: string; enabled: boolean; storeSlug?: string }) =>
      webApiClient.request<unknown>(`admin/stores/${id}/storefront`, {
        method: "PUT",
        body: storeSlug ? { enabled, store_slug: storeSlug } : { enabled },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin-store-detail"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-stores"] });
    },
  });
};

export const useGrantTrialMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, plan, duration, endDate }: { id: string; plan: string; duration?: string; endDate?: string }) =>
      webApiClient.request<unknown>(`admin/stores/${id}/grant-trial`, {
        method: "POST",
        body: { plan, duration, end_date: endDate }
      }),
    onSuccess: (_, variables) => {
      void queryClient.invalidateQueries({ queryKey: ["admin-stores"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-store-detail", variables.id] });
      void queryClient.invalidateQueries({ queryKey: ["admin-summary"] });
    },
  });
};

export const useActivatePlanMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, plan, billingCycle, amount, reference, rebateAmount, rebateReason, awardReferralReward, start, paymentMethod }: { id: string } & ActivatePlanInput) =>
      webApiClient.request<unknown>(`admin/stores/${id}/activate-plan`, {
        method: "POST",
        body: {
          plan,
          billing_cycle: billingCycle,
          amount,
          reference,
          rebate_amount: rebateAmount,
          rebate_reason: rebateReason,
          award_referral_reward: awardReferralReward,
          start,
          ...(paymentMethod ? { payment_method: paymentMethod } : {}),
        },
      }),
    onSuccess: (_, variables) => {
      void queryClient.invalidateQueries({ queryKey: ["admin-plan-schedule"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-stores"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-store-detail", variables.id] });
      void queryClient.invalidateQueries({ queryKey: ["admin-summary"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-revenue"] });
    },
  });
};

export interface StorePurgePreview {
  store_id: string;
  store_name: string;
  sales_count: number;
  voided_sales_count?: number;
  sales_amount: string;
  products_count: number;
  customers_count: number;
  sign_ins_count: number;
  owner_deleted_too: boolean;
  owner_other_stores_count?: number;
  online_store_removed: boolean;
  blocked_reason?: string | null;
  unsent_changes: Array<{ device_id: string; device_label: string | null; changes: number; reported_at: string }>;
}

export const useStorePurgePreview = (id: string | null) =>
  useQuery({
    queryKey: ["admin-store-purge-preview", id],
    queryFn: () => webApiClient.request<StorePurgePreview>(`admin/stores/${id}/purge-preview`),
    enabled: id !== null,
    staleTime: 0,
  });

const invalidateStoreLists = (queryClient: ReturnType<typeof useQueryClient>) => {
  void queryClient.invalidateQueries({ queryKey: ["admin-stores"] });
  void queryClient.invalidateQueries({ queryKey: ["admin-store-detail"] });
  void queryClient.invalidateQueries({ queryKey: ["admin-summary"] });
};

export const useArchiveStoreMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason?: string }) =>
      webApiClient.request<unknown>(`admin/stores/${id}`, {
        method: "DELETE",
        body: { reason },
      }),
    onSuccess: () => invalidateStoreLists(queryClient),
  });
};

export const useRestoreStoreMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      webApiClient.request<RestoreStoreResult>(`admin/stores/${id}/restore`, { method: "POST" }),
    onSuccess: () => invalidateStoreLists(queryClient),
  });
};

export const usePurgeStoreMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, confirmation }: { id: string; confirmation: string }) =>
      webApiClient.request<{ removed: Record<string, number> }>(`admin/stores/${id}/purge`, {
        method: "DELETE",
        body: { confirmation },
      }),
    onSuccess: () => invalidateStoreLists(queryClient),
  });
};

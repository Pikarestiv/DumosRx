import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { webApiClient } from "./client";
import { useScopedKey } from "./query-scope";
import type { Coupon, PaginatedResponse } from "@/lib/types/admin";
import type {
  ReferralSummary,
  ReferralProgramSettings,
  ReferralRelationship,
  CreditTransaction,
} from "@/components/admin/marketing/types";

// Referrals Manager Hooks
export const useReferralsSummary = () => {
  return useQuery({
    queryKey: useScopedKey(["referrals-summary"]),
    queryFn: () => webApiClient.request<ReferralSummary>("admin/referrals/summary"),
  });
};

export const useReferralsSettings = () => {
  return useQuery({
    queryKey: useScopedKey(["referrals-settings"]),
    queryFn: () => webApiClient.request<ReferralProgramSettings>("admin/referrals/settings"),
  });
};

// Both endpoints paginate at 20/page server-side. The page argument (and the
// `meta` the response carries) is what lets the tables show more than the 20
// most recent rows - the credit audit log silently truncated to one page.
export const useReferralsRelationships = (page = 1) => {
  return useQuery({
    queryKey: useScopedKey(["referrals-relationships", page]),
    queryFn: () =>
      webApiClient.request<PaginatedResponse<ReferralRelationship>>(
        `admin/referrals?page=${page}`,
      ),
  });
};

export const useReferrerReferrals = (referrerId: string | null) => {
  return useQuery({
    queryKey: useScopedKey(["referrals-relationships", "by-referrer", referrerId]),
    queryFn: () =>
      webApiClient.request<PaginatedResponse<ReferralRelationship>>(
        `admin/referrals?referrer_id=${encodeURIComponent(referrerId ?? "")}&per_page=50`,
      ),
    enabled: referrerId !== null,
  });
};

export interface ReferralRewardPreview {
  eligible: boolean;
  reason: string | null;
  referrer_name: string | null;
  reward_percentage: number;
}

export type ReferralRewardTarget = { kind: "users" | "stores"; id: string };

export const referralRewardAmount = (paidAmount: number, percentage: number) =>
  Math.round(paidAmount * percentage) / 100;

export const useReferralRewardPreview = (target: ReferralRewardTarget | null) => {
  return useQuery({
    queryKey: useScopedKey(["referral-reward-preview", target?.kind, target?.id]),
    queryFn: () =>
      webApiClient.request<ReferralRewardPreview>(
        `admin/${target?.kind}/${target?.id}/referral-reward-preview`,
      ),
    enabled: target !== null,
  });
};

export const useReferralsTransactions = (page = 1) => {
  return useQuery({
    queryKey: useScopedKey(["referrals-transactions", page]),
    queryFn: () =>
      webApiClient.request<PaginatedResponse<CreditTransaction>>(
        `admin/referrals/transactions?page=${page}`,
      ),
  });
};

export const useUpdateReferralsSettingsMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (settings: ReferralProgramSettings) =>
      webApiClient.request<unknown>("admin/referrals/settings", {
        method: "PUT",
        body: settings,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["referrals-settings"] });
    },
  });
};

export const useAdjustReferralsCreditsMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      user_id: string;
      amount: number;
      type: string;
      description: string;
      referred_user_id?: string;
      reference?: string;
    }) =>
      webApiClient.request<{ message: string; referral_credits: number }>(
        "admin/referrals/adjust-credits",
        {
          method: "POST",
          body: payload,
        },
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["referrals-summary"] });
      void queryClient.invalidateQueries({ queryKey: ["referrals-relationships"] });
      void queryClient.invalidateQueries({ queryKey: ["referrals-transactions"] });
    },
  });
};

// Coupons Manager Hooks
export const useAdminCoupons = () => {
  return useQuery({
    queryKey: useScopedKey(["admin-coupons"]),
    queryFn: () => webApiClient.request<Coupon[] | { data: Coupon[] }>("admin/coupons"),
  });
};

export const useGenerateCouponMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      webApiClient.request<unknown>("admin/coupons", {
        method: "POST",
        body: payload,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin-coupons"] });
    },
  });
};

export const useUpdateCouponMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Record<string, unknown> }) =>
      webApiClient.request<unknown>(`admin/coupons/${id}`, {
        method: "PUT",
        body: payload,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin-coupons"] });
    },
  });
};

export const useToggleCouponMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      webApiClient.request<unknown>(`admin/coupons/${id}/toggle`, {
        method: "PUT",
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin-coupons"] });
    },
  });
};

export const useDeleteCouponMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      webApiClient.request<unknown>(`admin/coupons/${id}`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin-coupons"] });
    },
  });
};

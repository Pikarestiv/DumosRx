import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { webApiClient } from "./client";
import { useScopedKey } from "./query-scope";

export type PlanStart = "now" | "after_current";

export type PlanTarget = { kind: "users" | "stores"; id: string };

export interface ActivatePlanInput {
  plan: string;
  billingCycle: string;
  amount: number;
  reference?: string;
  rebateAmount?: number;
  rebateReason?: string;
  awardReferralReward: boolean;
  start: PlanStart;
  paymentMethod?: string;
}

export interface PlanScheduleEntry {
  plan: string;
  is_trial: boolean;
  start_date: string;
  end_date: string;
}

export interface AdminPlanSchedule {
  current: PlanScheduleEntry | null;
  scheduled: PlanScheduleEntry | null;
  trial?: PlanScheduleEntry | null;
  covered_after_trial_until?: string | null;
}

export const usePlanSchedule = (target: PlanTarget | null) => {
  return useQuery({
    queryKey: useScopedKey(["admin-plan-schedule", target?.kind, target?.id]),
    queryFn: () =>
      webApiClient.request<AdminPlanSchedule>(`admin/${target?.kind}/${target?.id}/plan-schedule`),
    enabled: target !== null,
  });
};

export const useEndTrialMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ kind, id }: PlanTarget) =>
      webApiClient.request<unknown>(`admin/${kind}/${id}/end-trial`, { method: "POST" }),
    onSuccess: () => {
      for (const key of ["admin-stores", "admin-users", "admin-store-detail", "admin-summary", "admin-subscription-lifecycle", "admin-subscription-bucket", "admin-plan-schedule"]) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });
};

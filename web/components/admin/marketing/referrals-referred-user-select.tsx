"use client";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useReferrerReferrals } from "@/lib/api/admin-hooks";
import type { ReferralRelationship } from "./types";

const NONE = "none";

export const referralLabel = (referral: ReferralRelationship) =>
  `${referral.first_name} ${referral.last_name}`.trim() +
  (referral.store?.name ? ` (${referral.store.name})` : "");

export function ReferredUserSelect({
  referrerId,
  selected,
  onSelect,
}: {
  referrerId: string;
  selected: ReferralRelationship | null;
  onSelect: (referral: ReferralRelationship | null) => void;
}) {
  const { data, isLoading, error } = useReferrerReferrals(referrerId);
  const referrals = data?.data ?? [];

  const placeholder = error
    ? "Could not load this user's referrals"
    : isLoading
      ? "Loading referrals..."
      : referrals.length === 0
        ? "This user has not referred anyone"
        : "Not linked to a referral";

  return (
    <Select
      value={selected?.id ?? NONE}
      onValueChange={(id) => onSelect(referrals.find((r) => r.id === id) ?? null)}
      disabled={isLoading || referrals.length === 0}
    >
      <SelectTrigger
        id="referred-user"
        aria-label="Referred user"
        className="bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800"
      >
        <SelectValue placeholder={placeholder}>
          {selected ? referralLabel(selected) : placeholder}
        </SelectValue>
      </SelectTrigger>
      <SelectContent className="bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100">
        <SelectItem value={NONE}>Not linked to a referral</SelectItem>
        {referrals.map((referral) => (
          <SelectItem key={referral.id} value={referral.id}>
            {referralLabel(referral)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

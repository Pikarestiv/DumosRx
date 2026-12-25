"use client";

import { Button } from "@/components/ui/button";
import { SETTINGS_CARD_SURFACE } from "@/components/settings/shared/settings-card";
import type { SubscriptionStatus } from "@/lib/types/subscription-plans";
import { cn } from "@/lib/utils";
import { formatDateSafe } from "@/lib/utils/date-utils";

const RING_DAYS = 30;

function capitalize(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function DaysRing({ days }: { days: number }) {
  const r = 26;
  const circumference = 2 * Math.PI * r;
  const filled = Math.min(days, RING_DAYS) / RING_DAYS;
  return (
    <div className="relative h-16 w-16 shrink-0" aria-hidden>
      <svg viewBox="0 0 64 64" className="h-16 w-16 -rotate-90">
        <circle cx="32" cy="32" r={r} strokeWidth="6" className="fill-none stroke-amber-100 dark:stroke-amber-950" />
        <circle
          cx="32"
          cy="32"
          r={r}
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - filled)}
          className="fill-none stroke-amber-500"
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-sm font-bold text-amber-700 dark:text-amber-300">
        {days}
      </span>
    </div>
  );
}

interface SubscriptionStatusAlertProps {
  subStatus: SubscriptionStatus | undefined;
  onSubscribe?: () => void;
  subscribeDisabled?: boolean;
}

export function SubscriptionStatusAlert({ subStatus, onSubscribe, subscribeDisabled }: SubscriptionStatusAlertProps) {
  if (!subStatus) return null;

  const planName = capitalize(subStatus.plan || "Free");
  const daysLeft = Math.max(0, Math.floor(Number(subStatus.days_remaining ?? 0)));
  const isInactive = subStatus.status === "inactive";
  const isTrial = subStatus.status === "active" && subStatus.is_trial === true;
  const isFreePlan = subStatus.plan?.toLowerCase().includes("free");
  const isExpiringSoon = subStatus.status === "active" && !isTrial && !isFreePlan && daysLeft < 7;
  const scheduled = subStatus.status === "active" ? subStatus.scheduled : null;
  const needsAction = !scheduled && (isInactive || isTrial || isExpiringSoon);

  const badge = isInactive ? "Expired" : isTrial ? "Free trial" : "Current plan";
  const message = scheduled
    ? `${daysLeft} days left. Your ${capitalize(scheduled.plan)} plan starts on ${formatDateSafe(scheduled.starts_at, "dd/MM/yyyy HH:mm")}, when this one ends.`
    : isInactive
    ? "You have no active subscription. Subscribe to keep cloud sync and backups running."
    : isTrial
      ? `${daysLeft} days left. Subscribe before it ends to keep cloud sync and backups running.`
      : isExpiringSoon
        ? `${daysLeft} days left. Renew to keep cloud sync and backups running.`
        : isFreePlan
          ? "Your data stays on this device. Choose a paid plan to sync it to the cloud."
          : "Your subscription is active.";

  return (
    <section aria-label="Your plan" className={cn(SETTINGS_CARD_SURFACE, "flex flex-wrap items-center gap-4 px-5 py-5 sm:px-6")}>
      {(isTrial || isExpiringSoon) && <DaysRing days={daysLeft} />}
      <div className="min-w-0 flex-1 basis-64">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold">{planName}</h2>
          <span
            className={cn(
              "rounded-full px-2.5 py-0.5 text-xs font-medium",
              isInactive && "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300",
              isTrial && "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
              !isInactive && !isTrial && "bg-primary/10 text-primary",
            )}
          >
            {badge}
          </span>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">{message}</p>
      </div>
      {needsAction && !isFreePlan && onSubscribe && (
        <Button onClick={onSubscribe} disabled={subscribeDisabled}>
          Subscribe to {planName}
        </Button>
      )}
    </section>
  );
}

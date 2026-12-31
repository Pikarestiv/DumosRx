import { format } from "date-fns";
import { formatStoreMoney, titleCase } from "@/lib/admin/store-row-format";
import { formatDateSafe } from "@/lib/utils/date-utils";
import type { AdminStoreDetail } from "@/lib/types/admin-store-detail";

const DAY = 86_400_000;

export const plural = (n: number, noun: string) => `${n.toLocaleString()} ${noun}${n === 1 ? "" : "s"}`;

export function growthSentence(pct: number | null | undefined): string | null {
  if (pct == null || !Number.isFinite(pct)) return null;
  const rounded = Math.round(Math.abs(pct));
  if (rounded === 0) return "About the same as the 30 days before.";
  return `${rounded}% ${pct < 0 ? "less" : "more"} than the 30 days before.`;
}

function localDate(bucket: string): Date | null {
  const parts = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(bucket);
  return parts ? new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3] ?? 1)) : null;
}

export function bucketLabel(bucket: string, monthly: boolean, long = false): string {
  const date = localDate(bucket);
  if (!date) return bucket;
  if (monthly) return format(date, long ? "MMMM yyyy" : "MMM");
  return format(date, long ? "dd/MM/yyyy" : "dd/MM");
}

function fromNow(value: string, now: Date): string {
  const days = Math.ceil((new Date(value).getTime() - now.getTime()) / DAY);
  return days <= 0 ? "today" : `${plural(days, "day")} from now`;
}

export function planName(store: AdminStoreDetail): string {
  const summary = store.plan_summary;
  if (!summary || summary.state === "none") return "No plan";
  return `${titleCase(summary.name)}${summary.is_trial ? " trial" : ""}`;
}

export function priceLine(store: AdminStoreDetail, price: number | null): string | null {
  const cycle = store.plan_summary?.billing_cycle;
  if (price === null || !cycle || store.plan_summary?.is_trial || store.currency?.toUpperCase() !== "NGN") return null;
  return `${formatStoreMoney(price, "NGN")} a ${cycle === "yearly" ? "year" : "month"}`;
}

export function planStatusLine(store: AdminStoreDetail, now: Date): string {
  const summary = store.plan_summary;
  if (!summary || summary.state === "none") return "This store's owner has no plan.";
  const end = summary.paid_to ?? summary.ends_at;
  const date = formatDateSafe(end, "dd/MM/yyyy", "");
  if (!end || !date) return summary.is_trial ? "On a free trial." : "Paid, with no end date recorded.";
  if (new Date(end).getTime() <= now.getTime() || summary.state === "lapsed") return `Ended ${date}.`;
  if (summary.is_trial) return `Ends ${date}, ${fromNow(end, now)}.`;
  return `Paid to ${date}, ${fromNow(end, now)}.`;
}

export function paidLines(store: AdminStoreDetail): string[] | null {
  const summary = store.billing_summary;
  if (!summary) return null;
  const totals = Array.isArray(summary.paid_by_currency) ? [] : Object.entries(summary.paid_by_currency ?? {});
  if (totals.length === 0) return ["Nothing paid to DumosRx yet."];
  const across = (store.owner_store_count ?? 1) > 1 ? ` across their ${store.owner_store_count} stores` : "";
  const payments = plural(summary.payments_count, "payment");
  if (totals.length === 1) return [`Paid DumosRx ${formatStoreMoney(totals[0][1], totals[0][0])} so far${across}, in ${payments}.`];
  return [...totals.map(([code, amount]) => `Paid DumosRx ${formatStoreMoney(amount, code)} so far${across}.`), `${payments} in all.`];
}

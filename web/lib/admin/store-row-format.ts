import { format, isSameDay, subDays } from "date-fns";
import { formatDateSafe } from "@/lib/utils/date-utils";
import type { AdminStoreSummary } from "@/lib/types/admin";

export type LineTone = "muted" | "warning" | "danger";
export interface ToneLine {
  text: string;
  tone: LineTone;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const TRIAL_WARNING_DAYS = 3;
const WEEKDAY_WINDOW_DAYS = 6;
const OFFLINE_HOURS_LIMIT = 48;

const count = (n: number, noun: string) => `${n.toLocaleString()} ${noun}${n === 1 ? "" : "s"}`;

const timeOf = (value: string | null | undefined) => {
  const time = value ? new Date(value).getTime() : NaN;
  return Number.isNaN(time) ? null : time;
};

const WHOLE_UNITS = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

export function formatStoreMoney(amount: number, currency: string | null | undefined): string {
  const code = (currency ?? "").trim().toUpperCase() || "NGN";
  return `${code === "NGN" ? "₦" : `${code} `}${WHOLE_UNITS.format(amount)}`;
}

export const titleCase = (value: string) => (value ? value.charAt(0).toUpperCase() + value.slice(1) : value);

function contactAgo(contactAt: string | null | undefined, now: Date): string {
  const contact = timeOf(contactAt);
  if (contact === null) return "Never";
  const elapsed = now.getTime() - contact;
  if (elapsed < MINUTE) return "Just now";
  if (elapsed < HOUR) return `${Math.floor(elapsed / MINUTE)} min ago`;
  const clock = formatDateSafe(contactAt, "HH:mm", "");
  if (isSameDay(contact, now)) return `${clock} today`;
  if (isSameDay(contact, subDays(now, 1))) return `Yesterday ${clock}`;
  return formatDateSafe(contactAt, "dd/MM/yyyy HH:mm", "Never");
}

export function syncReason(row: AdminStoreSummary, now: Date): ToneLine | null {
  const status = row.operating_status;
  if (!status) return null;
  if (status.key === "sync_failing") {
    return status.stuck_changes ? { text: `${count(status.stuck_changes, "change")} stuck`, tone: "danger" } : null;
  }
  if (status.key === "quiet") {
    const lastSale = timeOf(status.last_sale_at);
    if (lastSale === null) return { text: "No sales yet", tone: "muted" };
    const since = now.getTime() - lastSale < WEEKDAY_WINDOW_DAYS * DAY ? format(lastSale, "EEEE") : formatDateSafe(status.last_sale_at, "dd/MM/yyyy");
    return { text: `No sales since ${since}`, tone: "muted" };
  }
  if (status.key === "offline") {
    const contact = timeOf(status.contact_at);
    if (contact === null) return null;
    const hours = Math.floor((now.getTime() - contact) / HOUR);
    const away = hours < OFFLINE_HOURS_LIMIT ? count(hours, "hour") : count(Math.floor(hours / 24), "day");
    return { text: `Offline for ${away}`, tone: "muted" };
  }
  return null;
}

export function storeChip(row: AdminStoreSummary): { key: string; label: string } {
  if (row.status?.toLowerCase() === "suspended") return { key: "suspended", label: "Suspended" };
  const status = row.operating_status;
  if (!status) return { key: "unknown", label: "Not checked yet" };
  return { key: status.key, label: status.display_label || status.label };
}

export function lastSyncLines(row: AdminStoreSummary, now: Date): { primary: string; secondary: ToneLine | null; exact: string | null } {
  if (!row.operating_status) return { primary: "Not checked yet", secondary: null, exact: null };
  const contactAt = row.operating_status.contact_at;
  return {
    primary: contactAgo(contactAt, now),
    secondary: syncReason(row, now),
    exact: timeOf(contactAt) === null ? null : formatDateSafe(contactAt, "dd/MM/yyyy HH:mm"),
  };
}

export function planLines(row: AdminStoreSummary, now: Date): { name: string; detail: ToneLine | null } {
  const sub = row.subscription;
  if (!sub) return { name: titleCase(row.plan), detail: null };
  const name = `${titleCase(sub.name)}${sub.is_trial ? " trial" : ""}`;
  const ends = timeOf(sub.ends_at);
  const date = formatDateSafe(sub.ends_at, "dd/MM/yyyy");
  const ended = ends !== null && ends <= now.getTime();
  if (sub.is_trial && ends !== null && (ended || sub.overdue_days != null)) return { name, detail: { text: `Ended ${date}`, tone: "danger" } };
  if (sub.overdue_days != null) {
    return { name, detail: { text: sub.overdue_days > 0 ? `${count(sub.overdue_days, "day")} overdue` : "Due today", tone: "danger" } };
  }
  if (ends === null || sub.state === "none") return { name, detail: null };
  if (ended) return { name, detail: { text: `Ended ${date}`, tone: "danger" } };
  if (sub.is_trial) {
    return { name, detail: { text: `Ends ${date}`, tone: ends - now.getTime() <= TRIAL_WARNING_DAYS * DAY ? "warning" : "muted" } };
  }
  return { name, detail: { text: `Paid to ${date}`, tone: "muted" } };
}

export function salesLines(row: AdminStoreSummary): { amount: string; detail: string | null } {
  if (row.sales_30d_count === 0) return { amount: "None yet", detail: null };
  if (!row.sales_30d_amount) return { amount: "Not known yet", detail: null };
  return { amount: row.sales_30d_amount, detail: row.sales_30d_count == null ? null : count(row.sales_30d_count, "sale") };
}

export function stockLines(row: AdminStoreSummary): { amount: string; detail: string | null } {
  if (!row.stock_at_cost) return { amount: "Not known yet", detail: null };
  return { amount: row.stock_at_cost, detail: row.products_count == null ? null : count(row.products_count, "product") };
}

export const TONE_CLASSES = new Map<LineTone, string>([
  ["muted", "text-slate-500 dark:text-slate-400"],
  ["warning", "font-semibold text-amber-700 dark:text-amber-400"],
  ["danger", "font-semibold text-rose-700 dark:text-rose-400"],
]);

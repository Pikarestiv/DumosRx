import { formatDateSafe } from "@/lib/utils/date-utils";
import { isSuspended } from "@/lib/admin/store-detail-summary";
import type { AdminStoreDetail } from "@/lib/types/admin-store-detail";

export type NeedsYouKey = "suspended" | "stuck" | "offline" | "overdue" | "trial" | "quiet";

export interface NeedsYouItem {
  key: NeedsYouKey;
  tone: "danger" | "warning";
  title: string;
  body: string;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const OFFLINE_AFTER_HOURS = 24;
const OFFLINE_IN_DAYS_AFTER_HOURS = 48;
const TRIAL_WARNING_DAYS = 3;

const plural = (n: number, noun: string) => `${n.toLocaleString()} ${noun}${n === 1 ? "" : "s"}`;

const timeOf = (value: string | null | undefined) => {
  const time = value ? new Date(value).getTime() : NaN;
  return Number.isNaN(time) ? null : time;
};

function offline(store: AdminStoreDetail, now: Date): NeedsYouItem | null {
  const status = store.operating_status;
  if (status?.key !== "offline") return null;
  const contact = timeOf(status.contact_at);
  if (contact === null) {
    return { key: "offline", tone: "warning", title: "No device has connected yet", body: "Nothing from this store has reached the server." };
  }
  const hours = Math.floor((now.getTime() - contact) / HOUR);
  if (hours < OFFLINE_AFTER_HOURS) return null;
  const away = hours < OFFLINE_IN_DAYS_AFTER_HOURS ? plural(hours, "hour") : plural(Math.floor(hours / 24), "day");
  return {
    key: "offline",
    tone: "warning",
    title: `Offline for ${away}`,
    body: `No device has reached the server since ${formatDateSafe(status.contact_at, "dd/MM/yyyy HH:mm")}. Sales made since then are still on the device.`,
  };
}

function plan(store: AdminStoreDetail, now: Date): NeedsYouItem | null {
  const summary = store.plan_summary;
  if (!summary) return null;
  const lapsed = summary.state === "in_grace" || summary.state === "lapsed";
  if (lapsed && summary.is_trial) {
    const ended = formatDateSafe(summary.ends_at, "dd/MM/yyyy", "");
    return { key: "trial", tone: "warning", title: ended ? `Trial ended ${ended}` : "Trial ended", body: "The free trial is over and no plan has started since." };
  }
  if (lapsed) {
    const paidTo = formatDateSafe(summary.paid_to ?? summary.ends_at, "dd/MM/yyyy", "");
    return { key: "overdue", tone: "danger", title: "Payment overdue", body: paidTo ? `The plan was paid to ${paidTo}.` : "The plan has not been paid." };
  }
  const ends = timeOf(summary.ends_at);
  if (!summary.is_trial || ends === null || ends <= now.getTime()) return null;
  const days = Math.floor((ends - now.getTime()) / DAY);
  if (days > TRIAL_WARNING_DAYS) return null;
  return {
    key: "trial",
    tone: "warning",
    title: days === 0 ? "Trial ends today" : `Trial ends in ${plural(days, "day")}`,
    body: `The trial ends ${formatDateSafe(summary.ends_at, "dd/MM/yyyy HH:mm")}.`,
  };
}

function quiet(store: AdminStoreDetail): NeedsYouItem | null {
  const status = store.operating_status;
  if (status?.key !== "quiet") return null;
  const lastSale = formatDateSafe(status.last_sale_at, "dd/MM/yyyy", "");
  return {
    key: "quiet",
    tone: "warning",
    title: lastSale ? `No sales since ${lastSale}` : "No sales yet",
    body: "The devices are reaching the server, but no sales are coming in.",
  };
}

export function storeNeedsYou(store: AdminStoreDetail, now: Date): NeedsYouItem[] {
  const stuck = store.operating_status?.stuck_changes ?? 0;
  const items: Array<NeedsYouItem | null> = [
    isSuspended(store)
      ? { key: "suspended", tone: "danger", title: "Suspended", body: store.suspension_reason ? `Reason: ${store.suspension_reason}` : "The app is locked for everyone at this store once each device connects, until you unsuspend it." }
      : null,
    stuck > 0
      ? { key: "stuck", tone: "danger", title: `${plural(stuck, "change")} stuck`, body: "Changes from this store's devices are waiting to reach the server, so today's numbers may look low until they do." }
      : null,
    offline(store, now),
    plan(store, now),
    quiet(store),
  ];
  return items.filter((item): item is NeedsYouItem => item !== null);
}

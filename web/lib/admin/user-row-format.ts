import { isSameDay, subDays } from "date-fns";
import { formatDateSafe } from "@/lib/utils/date-utils";
import { storeChip, syncReason, type LineTone, type ToneLine } from "@/lib/admin/store-row-format";
import type { AdminStoreSummary, AdminUser, AdminUserStore } from "@/lib/types/admin";

const DAY = 24 * 60 * 60 * 1000;
const STALE_DAYS = 30;
const WEEKS_UNTIL_DAYS = 60;

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;
const lowerFirst = (text: string) => `${text.charAt(0).toLowerCase()}${text.slice(1)}`;

export function userStoreSummary(store: AdminUserStore): AdminStoreSummary {
  return {
    id: store.id,
    name: store.name,
    owner: "",
    plan: "",
    date: "",
    location: store.location ?? null,
    status: store.status?.display_label === "Suspended" ? "Suspended" : "Active",
    operating_status: store.status,
  };
}

const TONES = new Map<string, LineTone>([
  ["sync_failing", "danger"],
  ["suspended", "danger"],
  ["quiet", "warning"],
]);

export function storeStatusLine(store: AdminUserStore, now: Date): ToneLine {
  const summary = userStoreSummary(store);
  const { key, label } = storeChip(summary);
  const reason = key === "quiet" ? syncReason(summary, now) : null;
  return { text: reason ? `${label}, ${lowerFirst(reason.text)}` : label, tone: TONES.get(key) ?? "muted" };
}

const urgency = (store: AdminUserStore) => (storeChip(userStoreSummary(store)).key === "suspended" ? -1 : (store.status?.needs_rank ?? Number.MAX_SAFE_INTEGER));

export function ownerStoreLine(user: AdminUser, now: Date): { name: string | null; status: ToneLine | null } {
  const stores = user.stores ?? [];
  if (stores.length === 0) return { name: user.store_id ? (user.store ?? null) : null, status: null };
  const count = Math.max(user.store_count ?? stores.length, stores.length);
  if (count === 1) return { name: stores[0].name, status: storeStatusLine(stores[0], now) };

  const name = `${stores[0].name}, ${count} branches`;
  const allSelling = stores.length === count && stores.every((store) => storeChip(userStoreSummary(store)).key === "selling");
  if (allSelling) return { name, status: { text: count === 2 ? "Both selling" : "All selling", tone: "muted" } };
  const worst = [...stores].sort((a, b) => urgency(a) - urgency(b))[0];
  const line = storeStatusLine(worst, now);
  return { name, status: { text: `${worst.name}: ${lowerFirst(line.text)}`, tone: line.tone } };
}

export interface SignInLine {
  text: string;
  tone: LineTone;
  note: string | null;
}

function agoText(at: Date, now: Date): string {
  if (isSameDay(at, now)) return `Today ${formatDateSafe(at, "HH:mm", "")}`;
  if (isSameDay(at, subDays(now, 1))) return "Yesterday";
  const days = Math.max(1, Math.floor((now.getTime() - at.getTime()) / DAY));
  if (days < 7) return `${plural(days, "day")} ago`;
  if (days < WEEKS_UNTIL_DAYS) return `${plural(Math.floor(days / 7), "week")} ago`;
  return `${plural(Math.floor(days / 30), "month")} ago`;
}

export function signInLine(user: Pick<AdminUser, "last_login_at" | "stores">, now: Date): SignInLine {
  const at = user.last_login_at ? new Date(user.last_login_at) : null;
  if (!at || Number.isNaN(at.getTime())) {
    const first = user.stores?.[0];
    const key = first ? storeChip(userStoreSummary(first)).key : null;
    return { text: "Never", tone: "warning", note: key === "selling" || key === "quiet" ? "Staff are using it" : null };
  }
  const stale = now.getTime() - at.getTime() > STALE_DAYS * DAY;
  return { text: agoText(at, now), tone: stale ? "warning" : "muted", note: null };
}

export const signedInSentence = (line: SignInLine) => (line.text === "Never" ? "Never signed in" : `Signed in ${lowerFirst(line.text)}`);

const PERMISSION_PHRASES: ReadonlyArray<readonly [string, string]> = [
  ["create_accounts", "registers stores"],
  ["grant_trials", "gives trials"],
  ["manage_account_status", "turns accounts off and on"],
  ["reset_user_passwords", "sends password links"],
  ["impersonate_store", "opens stores as the owner"],
  ["send_notifications", "messages owners"],
  ["view_platform_data", "sees every store and owner"],
];

const SUPER_ADMIN = { short: "Everything", long: "Can do everything, including deleting stores and changing roles." };
const LONG_PREFIXES = new Map([["platform_admin", "Partner or co-founder. "]]);

const capitalise = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

function sentence(phrases: string[]): string {
  if (phrases.length < 2) return phrases.join("");
  return `${phrases.slice(0, -1).join(", ")} and ${phrases.at(-1)}`;
}

export function roleSummary(slug: string, permissions: readonly string[] | null | undefined, form: "short" | "long"): string {
  if (slug === "super_admin") return SUPER_ADMIN[form];
  if (!permissions) return "";
  const phrases = PERMISSION_PHRASES.filter(([permission]) => permissions.includes(permission)).map(([, phrase]) => phrase);
  if (phrases.length === 0) return form === "short" ? "No permissions yet" : "No permissions yet.";
  if (form === "short") return capitalise(phrases.slice(0, 2).join(", "));
  return `${LONG_PREFIXES.get(slug) ?? ""}${capitalise(sentence(phrases))}.`;
}

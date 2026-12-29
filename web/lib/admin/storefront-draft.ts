import type { StorefrontSettingsInput } from "@/lib/api/admin-hooks-storefront";
import { splitTransferNote, type TransferFields } from "@/lib/admin/transfer-note";
import { isHexColour } from "@/lib/storefront-accent";
import { getStorefrontPreset } from "@/lib/storefront-presets";
import type { DayHours, OpeningHours, Weekday } from "@/lib/storefront-hours";
import { STOREFRONT_LOCALES, resolveEnabledLocales, resolveLocale, type StorefrontLocale } from "@/lib/storefront-i18n";
import { DEFAULT_STOREFRONT_THEME_ID, resolveStorefrontPreset } from "@/lib/storefront-themes";
import type { AdminStoreDetail, AdminStorefrontEntitlements } from "@/lib/types/admin-store-detail";

type Storefront = AdminStoreDetail["storefront"];

export interface StorefrontDraft extends TransferFields {
  theme: string;
  accent: string;
  tagline: string;
  whatsapp: string;
  pickup: string;
  hours: OpeningHours;
  deliveryAvailable: boolean;
  deliveryNote: string;
  payOnDelivery: boolean;
  transferNote: string;
  paymentInstructions: string;
  showServices: boolean;
  locale: StorefrontLocale;
  allowSwitch: boolean;
  ownerStyle: boolean;
}

export type TransferSuggestion = { kind: "split"; fields: TransferFields } | { kind: "unsplit"; text: string };

export const WEEK: { key: Weekday; label: string }[] = [
  { key: "mon", label: "Monday" },
  { key: "tue", label: "Tuesday" },
  { key: "wed", label: "Wednesday" },
  { key: "thu", label: "Thursday" },
  { key: "fri", label: "Friday" },
  { key: "sat", label: "Saturday" },
  { key: "sun", label: "Sunday" },
];

export const PICKUP_MINUTES = [10, 15, 20, 30, 45, 60, 90, 120];
export const WHATSAPP_PATTERN = /^\+[0-9 ()-]{6,31}$/;
export const ACCOUNT_NUMBER_PATTERN = /^[0-9A-Za-z \-]{4,34}$/;

export const hasTransferFields = (storefront: Storefront) => storefront.transfer_bank_name !== undefined;

const cleanHours = (hours: OpeningHours | null | undefined): OpeningHours =>
  Object.fromEntries(WEEK.flatMap(({ key }) => (hours?.[key] ? [[key, hours[key]]] : [])));

export function draftFrom(storefront: Storefront): StorefrontDraft {
  const locale = resolveLocale(storefront.locale);
  return {
    theme: storefront.theme ?? DEFAULT_STOREFRONT_THEME_ID,
    accent: storefront.accent ?? "",
    tagline: storefront.tagline ?? "",
    whatsapp: storefront.whatsapp ?? "",
    pickup: storefront.pickup_minutes ? String(storefront.pickup_minutes) : "",
    hours: cleanHours(storefront.opening_hours as OpeningHours | null),
    deliveryAvailable: Boolean(storefront.delivery_available),
    deliveryNote: storefront.delivery_note ?? "",
    payOnDelivery: Boolean(storefront.pay_on_delivery),
    bankName: storefront.transfer_bank_name ?? "",
    accountNumber: storefront.transfer_account_number ?? "",
    accountName: storefront.transfer_account_name ?? "",
    transferNote: storefront.transfer_note ?? "",
    paymentInstructions: storefront.payment_instructions ?? "",
    showServices: Boolean(storefront.show_services),
    locale,
    allowSwitch: resolveEnabledLocales(locale, storefront.enabled_locales).length > 1,
    ownerStyle: Boolean(storefront.owner_style_enabled),
  };
}

export function transferSuggestion(storefront: Storefront): TransferSuggestion | null {
  const text = storefront.payment_instructions?.trim();
  const fieldsSet = [storefront.transfer_bank_name, storefront.transfer_account_number, storefront.transfer_account_name, storefront.transfer_note].some(Boolean);
  if (!text || !hasTransferFields(storefront) || fieldsSet) return null;
  const fields = splitTransferNote(text);
  return fields ? { kind: "split", fields } : { kind: "unsplit", text };
}

const blank = (value: string) => value.trim() || null;

export function fullSettings(draft: StorefrontDraft, legacy: boolean): StorefrontSettingsInput {
  const hours = cleanHours(draft.hours);
  return {
    theme: draft.theme,
    accent: draft.accent === "" ? null : draft.accent.toUpperCase(),
    tagline: blank(draft.tagline),
    whatsapp: blank(draft.whatsapp),
    pickup_minutes: draft.pickup === "" ? null : Number(draft.pickup),
    opening_hours: Object.keys(hours).length ? hours : null,
    delivery_available: draft.deliveryAvailable,
    delivery_note: draft.deliveryAvailable ? blank(draft.deliveryNote) : null,
    pay_on_delivery: draft.deliveryAvailable && draft.payOnDelivery,
    ...(legacy
      ? { payment_instructions: blank(draft.paymentInstructions) }
      : {
          transfer_bank_name: blank(draft.bankName),
          transfer_account_number: blank(draft.accountNumber),
          transfer_account_name: blank(draft.accountName),
          transfer_note: blank(draft.transferNote),
        }),
    show_services: draft.showServices,
    locale: draft.locale,
    enabled_locales: draft.allowSwitch ? [draft.locale, ...STOREFRONT_LOCALES.filter((code) => code !== draft.locale)] : [draft.locale],
    owner_style_enabled: draft.ownerStyle,
  };
}

type SettingKey = keyof StorefrontSettingsInput;

const TOGETHER: SettingKey[][] = [
  ["transfer_bank_name", "transfer_account_number", "transfer_account_name", "transfer_note"],
  ["locale", "enabled_locales"],
  ["delivery_available", "delivery_note", "pay_on_delivery"],
];

const differs = (a: StorefrontSettingsInput, b: StorefrontSettingsInput, key: SettingKey) => JSON.stringify(a[key]) !== JSON.stringify(b[key]);

export function toSettings(saved: StorefrontDraft, draft: StorefrontDraft, legacy: boolean): StorefrontSettingsInput {
  const before = fullSettings(saved, legacy);
  const after = fullSettings(draft, legacy);
  const keys = new Set<SettingKey>();
  for (const key of Object.keys(after) as SettingKey[]) {
    if (!differs(before, after, key)) continue;
    for (const related of TOGETHER.find((group) => group.includes(key)) ?? [key]) keys.add(related);
  }
  return Object.fromEntries([...keys].map((key) => [key, after[key]])) as StorefrontSettingsInput;
}

const LABELLED: [string, SettingKey[]][] = [
  ["tagline", ["tagline"]],
  ["WhatsApp", ["whatsapp"]],
  ["pickup time", ["pickup_minutes"]],
  ["opening hours", ["opening_hours"]],
  ["delivery", ["delivery_available", "delivery_note", "pay_on_delivery"]],
  ["bank details", ["transfer_bank_name", "transfer_account_number", "transfer_account_name", "transfer_note", "payment_instructions"]],
  ["services", ["show_services"]],
  ["language", ["locale", "enabled_locales"]],
  ["owner look", ["owner_style_enabled"]],
];

export function storefrontChanges(saved: StorefrontDraft, draft: StorefrontDraft, storeType?: string | null): string[] {
  const before = fullSettings(saved, false);
  const after = fullSettings(draft, false);
  before.payment_instructions = blank(saved.paymentInstructions);
  after.payment_instructions = blank(draft.paymentInstructions);
  const styleChanged = resolveStorefrontPreset(saved.theme, storeType).id !== resolveStorefrontPreset(draft.theme, storeType).id;
  const colourChanged = differs(before, after, "accent") || (!styleChanged && saved.theme !== draft.theme);
  const labels = [...(styleChanged ? ["style"] : []), ...(colourChanged ? ["colour"] : [])];
  for (const [label, keys] of LABELLED) {
    if (!keys.some((key) => differs(before, after, key))) continue;
    if (label !== "opening hours") {
      labels.push(label);
      continue;
    }
    const days = WEEK.filter(({ key }) => JSON.stringify(saved.hours[key] ?? null) !== JSON.stringify(draft.hours[key] ?? null));
    labels.push(days.length === 1 ? `${days[0].label} hours` : label);
  }
  return labels;
}

const listOf = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

export const changesLine = (labels: string[]) =>
  `${labels.length} ${labels.length === 1 ? "change" : "changes"} not saved: ${listOf(labels)}`;

export type ColourMode = "accent" | "classic" | "own";

export function effectiveTheme(theme: string, entitlements: AdminStorefrontEntitlements | undefined): string {
  if (!entitlements || !getStorefrontPreset(theme) || entitlements.allowed_presets.includes(theme)) return theme;
  return entitlements.allowed_presets[0] ?? DEFAULT_STOREFRONT_THEME_ID;
}

export function colourMode(entitlements: AdminStorefrontEntitlements | undefined, theme: string, storeType?: string | null): ColourMode {
  if (!entitlements || entitlements.custom_accent_colour) return "accent";
  return resolveStorefrontPreset(effectiveTheme(theme, entitlements), storeType).id === resolveStorefrontPreset(null, storeType).id ? "classic" : "own";
}

export interface HoursGroup {
  days: Weekday[];
  label: string;
}

const sameDay = (a: DayHours | null | undefined, b: DayHours | null | undefined) =>
  (!a && !b) || (Boolean(a) && Boolean(b) && a?.open === b?.open && a?.close === b?.close);

const groupLabel = (days: Weekday[]) => {
  const names = days.map((day) => WEEK.find(({ key }) => key === day)?.label ?? day);
  if (names.length === 7) return "Every day";
  if (names.length === 1) return names[0];
  return names.length === 2 ? `${names[0]} and ${names[1]}` : `${names[0]} to ${names.at(-1)}`;
};

export function groupHours(hours: OpeningHours): HoursGroup[] {
  const groups: Weekday[][] = [];
  for (const { key } of WEEK) {
    const last = groups.at(-1);
    if (last && sameDay(hours[last[0]], hours[key])) last.push(key);
    else groups.push([key]);
  }
  return groups.map((days) => ({ days, label: groupLabel(days) }));
}

export function pickupOptions(current: string): number[] {
  const value = Number(current);
  const extra = current !== "" && Number.isInteger(value) && value > 0 && !PICKUP_MINUTES.includes(value) ? [value] : [];
  return [...PICKUP_MINUTES, ...extra].sort((a, b) => a - b);
}

export const hoursAreValid = (hours: OpeningHours) =>
  WEEK.every(({ key }) => {
    const day = hours[key];
    return !day || day.open < day.close;
  });

export function draftIsValid(draft: StorefrontDraft): boolean {
  return (
    (draft.accent === "" || isHexColour(draft.accent)) &&
    (draft.whatsapp.trim() === "" || WHATSAPP_PATTERN.test(draft.whatsapp.trim())) &&
    (draft.accountNumber.trim() === "" || ACCOUNT_NUMBER_PATTERN.test(draft.accountNumber.trim())) &&
    hoursAreValid(draft.hours)
  );
}

export const planName = (plan?: string) => (plan ? plan.charAt(0).toUpperCase() + plan.slice(1) : "This plan");

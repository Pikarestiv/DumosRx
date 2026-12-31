import { STORE_TYPES } from "@/lib/constants/store-types";

const DEFAULT_METHODS = ["cash", "card", "transfer", "credit", "mixed"];

const CURRENCY_LABELS = new Map<string, string>([
  ["NGN", "Naira (₦)"],
  ["XAF", "CFA franc (FCFA)"],
]);

const METHOD_WORDS = new Map<string, string>([
  ["cash", "cash"],
  ["card", "card"],
  ["transfer", "transfer"],
  ["credit", "credit"],
  ["mobile_money", "mobile money"],
]);

export function paymentMethodList(value: unknown): string[] {
  if (typeof value === "string") {
    try {
      return paymentMethodList(JSON.parse(value));
    } catch {
      return DEFAULT_METHODS;
    }
  }
  if (!Array.isArray(value)) return DEFAULT_METHODS;
  const methods = value.filter((entry): entry is string => typeof entry === "string" && entry.trim() !== "");
  return methods.length > 0 ? methods : DEFAULT_METHODS;
}

export function paymentSentence(value: unknown): string {
  const methods = paymentMethodList(value);
  const words = methods.filter((method) => method !== "mixed").map((method) => METHOD_WORDS.get(method) ?? method.replace(/_/g, " "));
  const mix = methods.includes("mixed");
  const sentence =
    words.length === 0
      ? "A mix"
      : mix
        ? `${words.join(", ")}, or a mix`
        : words.length === 1
          ? words[0]
          : `${words.slice(0, -1).join(", ")} or ${words[words.length - 1]}`;
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}

export function currencyLabel(code: string | null | undefined): string {
  const upper = (code ?? "").trim().toUpperCase();
  if (!upper) return "Not set";
  const known = CURRENCY_LABELS.get(upper);
  if (known) return known;
  try {
    const name = new Intl.DisplayNames(["en"], { type: "currency" }).of(upper);
    return name && name !== upper ? `${name} (${upper})` : upper;
  } catch {
    return upper;
  }
}

export function timezoneLabel(zone: string | null | undefined, at: Date = new Date()): string {
  if (!zone) return "Not set";
  if (zone === "UTC") return "UTC";
  try {
    const offset = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "shortOffset" })
      .formatToParts(at)
      .find((part) => part.type === "timeZoneName")?.value;
    const city = zone.split("/").pop()?.replace(/_/g, " ") ?? zone;
    return offset ? `${city} (${offset.replace("GMT", "UTC")})` : city;
  } catch {
    return zone;
  }
}

export function storeTypeLabel(type: string | null | undefined): string | null {
  if (!type) return null;
  return STORE_TYPES.find((entry) => entry.value === type)?.label ?? type.charAt(0).toUpperCase() + type.slice(1);
}

export const showsPcnLicence = (store: { store_type: string | null; pcn_license: string | null }) =>
  store.store_type === "pharmacy" || Boolean(store.pcn_license);

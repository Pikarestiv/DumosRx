export type ProfileKey =
  | "name"
  | "logo_url"
  | "address"
  | "phone"
  | "email"
  | "registration_number"
  | "tax_number"
  | "pcn_license";

export interface ProfileCompletenessItem {
  key: ProfileKey;
  label: string;
  fieldId: string;
  filled: boolean;
}

type ProfileValues = Partial<Record<ProfileKey, string | null | undefined>>;

const ITEMS: Omit<ProfileCompletenessItem, "filled">[] = [
  { key: "name", label: "business name", fieldId: "store-name" },
  { key: "logo_url", label: "logo", fieldId: "business-logo" },
  { key: "address", label: "address", fieldId: "address" },
  { key: "phone", label: "phone number", fieldId: "phone" },
  { key: "email", label: "email", fieldId: "email" },
  { key: "registration_number", label: "business registration number", fieldId: "registration-number" },
  { key: "tax_number", label: "TIN", fieldId: "tax-number" },
  { key: "pcn_license", label: "PCN licence number", fieldId: "pcn" },
];

export const PROFILE_FORM_FIELD_IDS: ReadonlySet<string> = new Set(
  ITEMS.filter((item) => item.key !== "pcn_license").map((item) => item.fieldId),
);

export function getBusinessProfileCompleteness(
  profile: ProfileValues | null | undefined,
  storeType: string,
) {
  const items = ITEMS.filter(
    (item) => item.key !== "pcn_license" || storeType === "pharmacy",
  ).map((item) => ({ ...item, filled: Boolean(profile?.[item.key]?.trim()) }));
  const completed = items.filter((item) => item.filled).length;
  return {
    items,
    completed,
    total: items.length,
    percentage: Math.round((completed / items.length) * 100),
    missing: items.filter((item) => !item.filled),
  };
}

export function describeMissingProfileItems(missing: ProfileCompletenessItem[]): string {
  if (missing.length === 0) return "";
  const labels = missing.map((item) => item.label);
  const list =
    labels.length === 1
      ? labels[0]
      : `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;
  return `Add your ${list} so customers and regulators see the full picture.`;
}

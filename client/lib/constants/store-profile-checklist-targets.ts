const BUSINESS_INFO_ROUTE = "/settings/business-info";

const FIELD_IDS = {
  name: "store-name",
  address: "address",
  phone: "phone",
  email: "email",
  logo_url: "business-logo",
  pcn_license: "pcn",
} as const;

export type StoreProfileChecklistKey = keyof typeof FIELD_IDS;

export function storeProfileChecklistTarget(key: StoreProfileChecklistKey): string {
  return `${BUSINESS_INFO_ROUTE}#${FIELD_IDS[key]}`;
}

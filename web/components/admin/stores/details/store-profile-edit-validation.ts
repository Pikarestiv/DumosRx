import { STORE_TYPE_VALUES } from "@/lib/constants/store-types";
import type { AdminStoreDetail, AdminStoreProfileUpdate } from "@/lib/types/admin";

export interface StoreProfileEditValues {
  name: string;
  store_type: string;
  address: string;
  location: string;
  phone: string;
  email: string;
  currency: string;
  timezone: string;
  vat_percentage: string;
  pcn_license: string;
  registration_number: string;
}

export type StoreProfileEditErrors = Partial<Record<keyof StoreProfileEditValues, string>>;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function toStoreEditValues(store: AdminStoreDetail): StoreProfileEditValues {
  return {
    name: store.name ?? "",
    store_type: store.store_type ?? "general",
    address: store.address ?? "",
    location: store.location ?? "",
    phone: store.phone ?? "",
    email: store.email ?? "",
    currency: store.currency ?? "NGN",
    timezone: store.timezone ?? "UTC",
    vat_percentage: store.vat_percentage != null ? String(store.vat_percentage) : "",
    pcn_license: store.pcn_license ?? "",
    registration_number: store.registration_number ?? "",
  };
}

export function validateStoreProfileEdit(values: StoreProfileEditValues): StoreProfileEditErrors {
  const errors: StoreProfileEditErrors = {};

  if (values.name.trim().length < 2) {
    errors.name = "Store name must be at least 2 characters.";
  }
  if (
    !STORE_TYPE_VALUES.includes(values.store_type as (typeof STORE_TYPE_VALUES)[number]) &&
    values.store_type !== "retail"
  ) {
    errors.store_type = "Select a valid store type.";
  }
  if (values.email.trim() !== "" && !EMAIL_PATTERN.test(values.email.trim())) {
    errors.email = "Enter a valid email address.";
  }
  if (values.currency.trim().length !== 3) {
    errors.currency = "Currency must be a 3-letter ISO code.";
  }
  if (values.timezone.trim().length === 0) {
    errors.timezone = "Timezone is required.";
  }
  if (values.vat_percentage.trim() !== "") {
    const parsed = Number(values.vat_percentage.trim());
    if (Number.isNaN(parsed) || parsed < 0 || parsed > 100) {
      errors.vat_percentage = "VAT must be between 0 and 100.";
    }
  }

  return errors;
}

export function buildStoreProfileUpdate(
  store: AdminStoreDetail,
  values: StoreProfileEditValues,
): AdminStoreProfileUpdate {
  const original = toStoreEditValues(store);
  const payload: AdminStoreProfileUpdate = {};

  if (values.name.trim() !== original.name) payload.name = values.name.trim();
  if (values.store_type !== original.store_type) payload.store_type = values.store_type;
  if (values.address.trim() !== original.address) payload.address = values.address.trim() || null;
  if (values.location.trim() !== original.location) payload.location = values.location.trim() || null;
  if (values.phone.trim() !== original.phone) payload.phone = values.phone.trim() || null;
  if (values.email.trim() !== original.email) payload.email = values.email.trim() || null;
  if (values.currency.trim().toUpperCase() !== original.currency.toUpperCase()) {
    payload.currency = values.currency.trim().toUpperCase();
  }
  if (values.timezone.trim() !== original.timezone) payload.timezone = values.timezone.trim();
  if (values.vat_percentage.trim() !== original.vat_percentage.trim()) {
    payload.vat_percentage =
      values.vat_percentage.trim() === "" ? null : Number(values.vat_percentage.trim());
  }
  if (values.pcn_license.trim() !== original.pcn_license) {
    payload.pcn_license = values.pcn_license.trim() || null;
  }
  if (values.registration_number.trim() !== original.registration_number) {
    payload.registration_number = values.registration_number.trim() || null;
  }

  return payload;
}

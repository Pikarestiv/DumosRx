import { useMemo, useState, type SetStateAction } from "react";
import type { StoreProfile } from "@/lib/context/store-context";
import { parseEnabledPaymentMethods } from "@/lib/payment-methods";
import { RECEIPT_FOOTER_DEFAULT } from "@/lib/constants";

function savedValues(storeProfile: StoreProfile | null, minimumSyncIntervalMinutes: number) {
  const p = storeProfile;
  const interval = Math.max(p?.auto_sync_interval || minimumSyncIntervalMinutes, minimumSyncIntervalMinutes);
  return {
    localName: p?.name || "",
    localAddress: p?.address || "",
    localPhone: p?.phone || "",
    localEmail: p?.email || "",
    localStoreSlug: p?.store_slug || "",
    localCurrency: p?.currency || "NGN",
    localVat: p?.vat_percentage?.toString() || "7.5",
    localResellerCommission: p?.reseller_commission_percentage?.toString() || "0",
    localPcn: p?.pcn_license || "",
    localRegistrationNumber: p?.registration_number || "",
    localTaxNumber: p?.tax_number || "",
    localReceiptHeader: p?.receipt_header || "",
    localReceiptFooter: p?.receipt_footer ?? RECEIPT_FOOTER_DEFAULT,
    localReceiptTagline: p?.receipt_tagline || "",
    showLogo: p?.show_logo_on_receipt === 1,
    logoPosition: (p?.receipt_logo_position === "beside" ? "beside" : "above") as "above" | "beside",
    showPhone: p?.show_phone_on_receipt === 1,
    showAddress: p?.show_address_on_receipt === 1,
    showBarcode: p?.show_barcode_on_receipt !== 0,
    hidePoweredBy: p?.hide_powered_by === 1,
    lowStockAlert: p?.low_stock_warning === 1,
    expiryAlert: p?.expiry_warning === 1,
    expiryDays: p?.expiry_warning_days?.toString() || "90",
    localLogo: p?.logo_url || "",
    autoSyncEnabled: p?.auto_sync_enabled !== 0,
    autoSyncInterval: interval.toString(),
    showRetailSuggestions: p?.show_retail_suggestions === 1,
    requirePaymentAccount: p?.require_payment_account === 1,
    onlineStoreEnabled: p?.online_store_enabled === 1,
    loyaltyProgramEnabled: p?.loyalty_program_enabled !== 0,
    enabledPaymentMethods: parseEnabledPaymentMethods(p?.enabled_payment_methods),
    requireSaleNotes: p?.require_sale_notes === 1,
    displayStockLevels: p?.display_stock_levels !== 0,
    uppercaseDisplayEnabled: p?.uppercase_display_enabled !== 0,
  };
}

type FormValues = ReturnType<typeof savedValues>;
type FormKey = keyof FormValues;

const sameValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function followUntouched(current: FormValues, before: FormValues, after: FormValues): FormValues {
  const next: Record<string, unknown> = { ...current };
  for (const key of Object.keys(after) as FormKey[]) {
    if (sameValue(current[key], before[key])) next[key] = after[key];
  }
  return next as FormValues;
}

export function useSettingsForm(storeProfile: StoreProfile | null, minimumSyncIntervalMinutes: number) {
  const [values, setValues] = useState(() => savedValues(storeProfile, minimumSyncIntervalMinutes));
  const [source, setSource] = useState({ storeProfile, minimumSyncIntervalMinutes });

  if (source.storeProfile !== storeProfile || source.minimumSyncIntervalMinutes !== minimumSyncIntervalMinutes) {
    setSource({ storeProfile, minimumSyncIntervalMinutes });
    if (storeProfile) {
      const before = savedValues(source.storeProfile, source.minimumSyncIntervalMinutes);
      const after = savedValues(storeProfile, minimumSyncIntervalMinutes);
      setValues((current) => followUntouched(current, before, after));
    }
  }

  const setters = useMemo(() => {
    const field =
      <K extends FormKey>(key: K) =>
      (value: SetStateAction<FormValues[K]>) =>
        setValues((current) => ({
          ...current,
          [key]: typeof value === "function" ? (value as (prev: FormValues[K]) => FormValues[K])(current[key]) : value,
        }));
    return {
      setLocalName: field("localName"),
      setLocalAddress: field("localAddress"),
      setLocalPhone: field("localPhone"),
      setLocalEmail: field("localEmail"),
      setLocalStoreSlug: field("localStoreSlug"),
      setLocalCurrency: field("localCurrency"),
      setLocalVat: field("localVat"),
      setLocalResellerCommission: field("localResellerCommission"),
      setLocalPcn: field("localPcn"),
      setLocalRegistrationNumber: field("localRegistrationNumber"),
      setLocalTaxNumber: field("localTaxNumber"),
      setLocalReceiptHeader: field("localReceiptHeader"),
      setLocalReceiptFooter: field("localReceiptFooter"),
      setLocalReceiptTagline: field("localReceiptTagline"),
      setShowLogo: field("showLogo"),
      setLogoPosition: field("logoPosition"),
      setShowPhone: field("showPhone"),
      setShowAddress: field("showAddress"),
      setShowBarcode: field("showBarcode"),
      setHidePoweredBy: field("hidePoweredBy"),
      setLowStockAlert: field("lowStockAlert"),
      setExpiryAlert: field("expiryAlert"),
      setExpiryDays: field("expiryDays"),
      setLocalLogo: field("localLogo"),
      setAutoSyncEnabled: field("autoSyncEnabled"),
      setAutoSyncInterval: field("autoSyncInterval"),
      setShowRetailSuggestions: field("showRetailSuggestions"),
      setRequirePaymentAccount: field("requirePaymentAccount"),
      setOnlineStoreEnabled: field("onlineStoreEnabled"),
      setLoyaltyProgramEnabled: field("loyaltyProgramEnabled"),
      setEnabledPaymentMethods: field("enabledPaymentMethods"),
      setRequireSaleNotes: field("requireSaleNotes"),
      setDisplayStockLevels: field("displayStockLevels"),
      setUppercaseDisplayEnabled: field("uppercaseDisplayEnabled"),
    };
  }, []);

  const resetToSaved = () => setValues(savedValues(storeProfile, minimumSyncIntervalMinutes));

  return { ...values, ...setters, resetToSaved };
}

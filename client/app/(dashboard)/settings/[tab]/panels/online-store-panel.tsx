"use client";

import { OnlineStorefrontCard } from "@/components/settings/store/online-storefront-card";
import { OnlinePaymentsSection } from "@/components/settings/store/online-payments-section";
import { EnterpriseBadge } from "@/components/settings/store/enterprise-badge";
import { SETTINGS_CARD_SURFACE } from "@/components/settings/shared/settings-card";
import { useFeatureGate } from "@/lib/hooks/use-feature-gate";
import type { SettingsState } from "@/hooks/use-settings";

export function OnlineStorePanel(s: SettingsState) {
  const { storefrontEntitlements } = useFeatureGate();

  return (
    <>
      <OnlineStorefrontCard localStoreSlug={s.localStoreSlug} onlineStoreEnabled={s.onlineStoreEnabled} />
      {s.storeProfile && !storefrontEntitlements.checkout_paystack && (
        <div className={`flex flex-wrap items-center justify-between gap-2 p-4 text-sm ${SETTINGS_CARD_SURFACE}`}>
          <span>Taking card payments on your storefront is part of the Enterprise plan.</span>
          <EnterpriseBadge />
        </div>
      )}
      {s.storeProfile && storefrontEntitlements.checkout_paystack && (
        <OnlinePaymentsSection
          storeId={s.storeProfile.id}
          connectedSubaccountCode={s.storeProfile.paystack_subaccount_code}
          connectedBankCode={s.storeProfile.paystack_bank_code}
          connectedAccountLast4={s.storeProfile.paystack_account_number_last4}
        />
      )}
    </>
  );
}

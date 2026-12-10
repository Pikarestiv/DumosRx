"use client";

import Link from "next/link";
import { PaymentSettingsCard } from "@/components/settings/store/payment-settings-card";
import { PaymentAccountsCard } from "@/components/settings/store/payment-accounts-card";
import { SettingsLinkCard } from "@/components/settings/shared/settings-card";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import type { SettingsState } from "@/hooks/use-settings";

export function PaymentMethodsPanel(s: SettingsState) {
  const canManageOnlineStore = useHasPermission("manage_online_store");

  return (
    <>
      <PaymentSettingsCard
        enabledPaymentMethods={s.enabledPaymentMethods}
        setEnabledPaymentMethods={s.setEnabledPaymentMethods}
      />
      <PaymentAccountsCard
        requirePaymentAccount={s.requirePaymentAccount}
        setRequirePaymentAccount={s.setRequirePaymentAccount}
      />
      {canManageOnlineStore && (
        <SettingsLinkCard
          title="Taking payments online?"
          description="Online payments for your storefront are set up in Online store."
          action={
            <Link href="/settings/online-store" className="text-sm font-medium text-primary hover:underline">
              Go to Online store →
            </Link>
          }
        />
      )}
    </>
  );
}

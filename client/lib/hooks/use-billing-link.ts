"use client";

import { useHasPermission } from "@/lib/hooks/use-permissions";
import { ACCOUNT_MANAGER_ROUTE } from "@/lib/constants/settings-tabs";

export const BILLING_ROUTE = "/settings/billing";

/** Where a plan or renewal link should go: Billing for whoever can open it, else the account manager in Help & support. */
export function useBillingLink(billingLabel: string) {
  const canManageBilling = useHasPermission("manage_billing");
  return canManageBilling
    ? { href: BILLING_ROUTE, label: billingLabel, canManageBilling }
    : { href: ACCOUNT_MANAGER_ROUTE, label: "Contact account manager", canManageBilling };
}

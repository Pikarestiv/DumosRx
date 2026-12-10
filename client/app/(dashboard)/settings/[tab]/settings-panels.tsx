"use client";

import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import { TabsContent } from "@/components/ui/tabs";
import { StaffManagement } from "@/components/settings/staff-management";
import { AccountSettings } from "@/components/settings/account/account-settings";
import { MultiStoreCard } from "@/components/settings/store/multi-store-card";
import { CategoriesTabs } from "@/components/settings/store/categories-tabs";
import { ProductUnitsCard } from "@/components/settings/store/product-units-card";
import { SystemSettings } from "@/components/settings/system-settings";
import { SettingsLinkCard } from "@/components/settings/shared/settings-card";
import { isTillInspectionSession } from "@/lib/utils/till-inspection";
import { isImpersonatedSession } from "@/lib/utils/impersonation";
import type { SettingsState } from "@/hooks/use-settings";
import Link from "next/link";

import { AppearancePanel } from "./panels/appearance-panel";
import { BusinessInfoPanel } from "./panels/business-info-panel";
import { StockAlertsPanel } from "./panels/stock-alerts-panel";
import { DangerZonePanel } from "./panels/danger-zone-panel";
import { SecurityPanel } from "./panels/security-panel";
import { PaymentMethodsPanel } from "./panels/payment-methods-panel";
import { ReceiptsPanel } from "./panels/receipts-panel";
import { CheckoutPanel } from "./panels/checkout-panel";
import { OnlineStorePanel } from "./panels/online-store-panel";
import { HelpSupportPanel } from "./panels/help-support-panel";

// Only one settings tab renders at a time, and these four are the heaviest and least-visited of the eighteen:
// Rationale: docs/CLIENT_COMMENTS.md#line-app-(dashboard)-settings-[tab]-settings-client-tsx-L38
const PanelFallback = () => <div className="py-10 text-center text-sm text-muted-foreground">Loading...</div>;

const BillingSettings = dynamic(
  () => import("@/components/settings/billing/billing-settings").then((m) => m.BillingSettings),
  { loading: PanelFallback },
);
const RolesPanel = dynamic(
  () => import("@/components/settings/roles-permissions/roles-panel").then((m) => m.RolesPanel),
  { loading: PanelFallback },
);
const DataSyncPanel = dynamic(() => import("./panels/data-sync-panel").then((m) => m.DataSyncPanel), {
  loading: PanelFallback,
});
const DeviceDiagnosticsPanel = dynamic(
  () => import("@/components/settings/device-diagnostics").then((m) => m.DeviceDiagnosticsPanel),
  { ssr: false },
);

function Panel({ value, show = true, children }: { value: string; show?: boolean; children: ReactNode }) {
  if (!show) return null;
  return (
    <TabsContent value={value} className="space-y-6">
      {children}
    </TabsContent>
  );
}

export function SettingsPanels(s: SettingsState) {
  const can = s.canAccessTab;
  return (
    <>
      <Panel value="appearance">
        <AppearancePanel {...s} />
      </Panel>
      <Panel value="my-profile" show={can("my-profile")}>
        <AccountSettings />
      </Panel>
      <Panel value="security">
        <SecurityPanel {...s} />
      </Panel>
      <Panel value="branches" show={can("branches")}>
        <MultiStoreCard />
        <SettingsLinkCard
          title="Looking for branch sales, stock value or the daily summary?"
          description="They moved to Reports, where the rest of your numbers live."
          action={
            <Link href="/reports?tab=branches" className="text-sm font-medium text-primary hover:underline">
              Open branch report →
            </Link>
          }
        />
      </Panel>
      <Panel value="staff" show={can("staff")}>
        <StaffManagement />
      </Panel>
      <Panel value="roles" show={can("roles")}>
        <RolesPanel />
      </Panel>
      <Panel value="billing" show={can("billing")}>
        <BillingSettings />
      </Panel>
      <Panel value="business-info" show={can("business-info")}>
        <BusinessInfoPanel {...s} />
      </Panel>
      <Panel value="checkout" show={can("checkout")}>
        <CheckoutPanel {...s} />
      </Panel>
      <Panel value="payment-methods" show={can("payment-methods")}>
        <PaymentMethodsPanel {...s} />
      </Panel>
      <Panel value="receipts" show={can("receipts")}>
        <ReceiptsPanel {...s} />
      </Panel>
      <Panel value="online-store" show={can("online-store")}>
        <OnlineStorePanel {...s} />
      </Panel>
      <Panel value="stock-alerts">
        <StockAlertsPanel {...s} />
      </Panel>
      <Panel value="units" show={can("units")}>
        <ProductUnitsCard />
      </Panel>
      <Panel value="categories" show={can("categories")}>
        <CategoriesTabs />
      </Panel>
      <Panel value="data-sync" show={can("data-sync")}>
        <DataSyncPanel {...s} />
      </Panel>
      <Panel value="app-updates" show={can("app-updates")}>
        <SystemSettings />
      </Panel>
      <Panel value="help-support" show={can("help-support")}>
        <HelpSupportPanel />
      </Panel>
      <Panel value="danger-zone" show={can("danger-zone")}>
        <DangerZonePanel {...s} />
      </Panel>
      {/* Support surface, not a store feature: — docs/CLIENT_COMMENTS.md#block-app-(dashboard)-settings-[tab]-settings-client-tsx-L240 */}
      <Panel value="diagnostics" show={isTillInspectionSession() || isImpersonatedSession()}>
        <DeviceDiagnosticsPanel />
      </Panel>
    </>
  );
}

"use client";

import { useEffect, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { ReportCenter } from "@/components/reports/report-center";
import dynamic from "next/dynamic";
import { useStore } from "@/lib/context/store-context";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { DayClosesView } from "@/components/reports/daily-close/day-closes-view";
import { ReportsTabNav } from "./reports-tab-nav";
import { resolveReportsTab } from "./resolve-reports-tab";
import { LockedModuleOverlay } from "@/components/dashboard/locked-module-overlay";

// All of recharts rides along with this dashboard, and only one Radix tab's content renders at a time — so the Analytics t…
// Rationale: docs/CLIENT_COMMENTS.md#line-app-(dashboard)-reports-page-tsx-L18
const BusinessIntelligenceDashboard = dynamic(
  () =>
    import("@/components/analytics").then((m) => m.BusinessIntelligenceDashboard),
  { ssr: false },
);

const FleetOverview = dynamic(
  () => import("@/components/settings/store/fleet-overview").then((m) => m.FleetOverview),
  { ssr: false },
);

export default function ReportsPage() {
  const { t: _t, storeType: _storeType } = useStore();
  const canViewReports = useHasPermission("view_reports");
  const canViewBranches = useHasPermission("manage_store_settings");
  const searchParams = useSearchParams();
  const router = useRouter();

  const tabParam = searchParams.get("tab");
  const defaultTab = canViewReports ? "reports" : "daily_close";

  const resolvedParamTab = tabParam
    ? resolveReportsTab(tabParam, canViewReports, defaultTab, canViewBranches)
    : null;
  const [activeTab, setActiveTab] = useState(resolvedParamTab ?? defaultTab);
  const [syncedParamTab, setSyncedParamTab] = useState(resolvedParamTab);
  if (resolvedParamTab !== syncedParamTab) {
    setSyncedParamTab(resolvedParamTab);
    if (resolvedParamTab) setActiveTab(resolvedParamTab);
  }

  const canViewAnalytics = canViewReports || canViewBranches;

  useEffect(() => {
    if (tabParam !== "branches" || !canViewBranches) return;
    const timer = setTimeout(() => document.getElementById("branches")?.scrollIntoView({ block: "start" }), 300);
    return () => clearTimeout(timer);
  }, [tabParam, canViewBranches]);

  const handleTabChange = (value: string) => {
    setActiveTab(value);
    router.push(`/reports?tab=${value}`, { scroll: false });
  };

  return (
    <Tabs value={activeTab} onValueChange={handleTabChange} className="gap-4">
      {/* The page design has no title slot; a top-level heading is still
          required for screen-reader/landmark navigation (WCAG 1.3.1/2.4.6). */}
      <h1 className="sr-only">Reports</h1>
      <div className="flex flex-col md:flex-row md:items-center gap-2.5">
        <ReportsTabNav canViewAnalytics={canViewAnalytics} />
      </div>

      {canViewReports && (
        <TabsContent value="reports" className="mt-0 border-none p-0">
          <div className="relative w-full h-full min-h-[500px]">
            <LockedModuleOverlay featureName="Advanced Reports" featureKey="advanced_reports" />
            <ReportCenter />
          </div>
        </TabsContent>
      )}

      <TabsContent value="daily_close" className="mt-0 border-none p-0">
        <div className="relative w-full h-full min-h-[500px]">
          <LockedModuleOverlay featureName="Daily Close Report" featureKey="daily_close_report" />
          <DayClosesView />
        </div>
      </TabsContent>

      {canViewAnalytics && (
        <TabsContent value="analytics" className="mt-0 border-none p-0 space-y-6">
          {canViewReports && (
            <div className="relative w-full h-full min-h-[500px]">
              <LockedModuleOverlay featureName="Advanced Reports" featureKey="advanced_reports" />
              <BusinessIntelligenceDashboard />
            </div>
          )}
          {canViewBranches && (
            <section id="branches" aria-label="Branches">
              <FleetOverview />
            </section>
          )}
        </TabsContent>
      )}
    </Tabs>
  );
}

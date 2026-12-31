"use client";

import { useEffect, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { Lock } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { ReportCenter } from "@/components/reports/report-center";
import dynamic from "next/dynamic";
import { useStore } from "@/lib/context/store-context";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { DayClosesView } from "@/components/reports/daily-close/day-closes-view";
import { ReportsTabNav } from "./reports-tab-nav";
import { defaultReportsTab, resolveReportsTab } from "./resolve-reports-tab";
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
  const canSeeOwnDay = useHasPermission(["process_sales", "run_daily_close"]);
  const searchParams = useSearchParams();
  const router = useRouter();

  const tabParam = searchParams.get("tab");
  const dayParam = searchParams.get("day");
  const defaultTab = defaultReportsTab(canViewReports, canViewBranches);

  const resolvedParamTab = tabParam
    ? resolveReportsTab(tabParam, canViewReports, defaultTab, canViewBranches)
    : null;
  const [chosenTab, setChosenTab] = useState(resolvedParamTab);
  const [syncedParamTab, setSyncedParamTab] = useState(resolvedParamTab);
  if (resolvedParamTab !== syncedParamTab) {
    setSyncedParamTab(resolvedParamTab);
    if (resolvedParamTab) setChosenTab(resolvedParamTab);
  }
  const activeTab = chosenTab ?? defaultTab;

  const myDayHref =
    !canViewReports && canSeeOwnDay && (tabParam === "daily_close" || !defaultTab)
      ? dayParam ? `/my-day?day=${encodeURIComponent(dayParam)}` : "/my-day"
      : null;
  useEffect(() => {
    if (myDayHref) router.replace(myDayHref);
  }, [myDayHref, router]);

  const canViewAnalytics = canViewReports || canViewBranches;

  const handleTabChange = (value: string) => {
    setChosenTab(value);
    router.push(`/reports?tab=${value}`, { scroll: false });
  };

  if (myDayHref) return null;
  if (!activeTab) {
    return (
      <section className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <h1 className="sr-only">Reports</h1>
        <EmptyState
          icon={Lock}
          title="You don't have access to reports"
          description="Ask an owner or admin for 'View reports'."
        />
      </section>
    );
  }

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

      {canViewReports && (
        <TabsContent value="daily_close" className="mt-0 border-none p-0">
          <div className="relative w-full h-full min-h-[500px]">
            <LockedModuleOverlay featureName="Daily Close Report" featureKey="daily_close_report" />
            <DayClosesView />
          </div>
        </TabsContent>
      )}

      {canViewAnalytics && (
        <TabsContent value="analytics" className="mt-0 border-none p-0 space-y-6">
          {canViewReports ? (
            <div className="relative w-full h-full min-h-[500px]">
              <LockedModuleOverlay featureName="Advanced Reports" featureKey="advanced_reports" />
              <BusinessIntelligenceDashboard
                initialTab={tabParam === "branches" && canViewBranches ? "branches" : undefined}
                branches={canViewBranches ? <FleetOverview /> : undefined}
              />
            </div>
          ) : (
            <section aria-label="Branches">
              <FleetOverview />
            </section>
          )}
        </TabsContent>
      )}
    </Tabs>
  );
}

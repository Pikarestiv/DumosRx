"use client";

import { useRef } from "react";
import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Lock } from "lucide-react";
import { useFleetStats } from "@/lib/hooks/use-fleet-stats";
import { useFeatureGate } from "@/lib/hooks/use-feature-gate";
import { useBillingLink } from "@/lib/hooks/use-billing-link";
import { useStore } from "@/lib/context/store-context";
import { TableExportMenu } from "@/components/reports/table-export-menu";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { FLEET_EXPORT_HEADERS, fleetExportRows } from "@/lib/utils/table-export";
import { FleetStatsCards } from "./fleet-stats-cards";
import { FleetStatsTable } from "./fleet-stats-table";
import { FleetDailySummary } from "./fleet-daily-summary";

function FleetStatsCardsSkeleton() {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
      {Array.from({ length: 4 }).map((_, i) => (
        <Card key={i}>
          <CardContent className="p-4 space-y-2">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-7 w-16" />
            <Skeleton className="h-5 w-14" />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function FleetStatsTableSkeleton() {
  return (
    <div className="space-y-3">
      <div className="flex gap-4 px-2">
        <Skeleton className="h-4 flex-1" />
        <Skeleton className="h-4 w-20" />
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-4 w-20" />
      </div>
      {Array.from({ length: 3 }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 px-2 py-2">
          <Skeleton className="h-4 flex-1" />
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-20" />
        </div>
      ))}
    </div>
  );
}

export function FleetOverview() {
  const { canManageMultiStore, getUpgradeMessage } = useFeatureGate();
  const upgrade = useBillingLink("Upgrade Plan");
  const { storeProfile } = useStore();
  const { data, isLoading, isError } = useFleetStats(canManageMultiStore);
  const canExport = useHasPermission("export_reports");
  const printRef = useRef<HTMLDivElement>(null);

  if (!canManageMultiStore) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Branch report</CardTitle>
          <CardDescription>A snapshot across every branch on your account.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-between gap-4 rounded-lg border p-4">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-full bg-primary/10 shrink-0">
                <Lock className="h-4 w-4 text-primary" />
              </div>
              <div className="space-y-0.5">
                <p className="text-sm font-medium">Branch report locked</p>
                <p className="text-xs text-muted-foreground max-w-sm">
                  {getUpgradeMessage(
                    "multi_store",
                    "Numbers across branches are available on higher plans.",
                  )}
                </p>
              </div>
            </div>
            <Button variant="default" className="shrink-0" asChild>
              <Link href={upgrade.href}>
                <Lock className="h-4 w-4 mr-2" />
                {upgrade.label}
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div className="space-y-1.5">
          <CardTitle>Branch report</CardTitle>
          <CardDescription>A snapshot across every branch on your account.</CardDescription>
        </div>
        {canExport && data && data.stores.length > 0 && (
          <TableExportMenu
            title="Branch report"
            storeName={storeProfile?.name || "Store"}
            filename="BranchReport"
            headers={FLEET_EXPORT_HEADERS}
            pdfRows={fleetExportRows(data.stores)}
            printRef={printRef}
          />
        )}
      </CardHeader>
      <CardContent ref={printRef} className="space-y-6">
        {isLoading ? (
          <>
            <FleetStatsCardsSkeleton />
            <FleetStatsTableSkeleton />
          </>
        ) : isError || !data ? (
          <p className="text-sm text-destructive">
            Couldn't load the branch report. Check your connection.
          </p>
        ) : (
          <>
            <FleetStatsCards stats={data.stats} currencyCode={storeProfile?.currency} />
            <FleetDailySummary />
            <FleetStatsTable stores={data.stores} />
          </>
        )}
      </CardContent>
    </Card>
  );
}

"use client";

import { useMediaQuery } from "@/hooks/use-media-query";
import { useStore } from "@/lib/context/store-context";
import { useUsers } from "@/lib/hooks/queries/use-users";
import { useReportCenter } from "@/lib/hooks/use-report-center";
import { getReportDrilldownColumn } from "@/lib/hooks/use-report-export";
import { useSaleDrilldown } from "@/lib/hooks/use-sale-drilldown";
import { describeReportRun } from "@/lib/utils/report-run-description";
import { TransactionDetailsDialog } from "@/components/pos/transaction-details-dialog";
import { ReportListNav } from "./report-list-nav";
import { ReportPanel } from "./report-panel";
import { paymentMethodLabel } from "./payment-method-select";

export function ReportCenter() {
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const center = useReportCenter({ preferFirstReport: isDesktop });
  const { storeProfile } = useStore();
  const { data: users = [] } = useUsers();
  const saleDrilldown = useSaleDrilldown();
  const { selected, filters } = center;

  const staff = users.find((u) => u.id === filters.staffId);
  const generatedLine = center.generatedAt > 0 ? describeReportRun({
    generatedAt: new Date(center.generatedAt),
    storeName: storeProfile?.name || "Store",
    dateRange: filters.dateRange,
    staffName: staff ? `${staff.first_name} ${staff.last_name ?? ""}`.trim() : undefined,
    paymentLabel: paymentMethodLabel(filters.paymentMethod),
    takesDateRange: center.takesDateRange,
    takesSalesFilters: center.takesSalesFilters,
  }) : null;
  const drilldownColumn = selected ? getReportDrilldownColumn(selected.id) : undefined;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[280px_minmax(0,1fr)] gap-5 items-start">
      <aside
        className={
          selected
            ? "hidden lg:block lg:bg-white lg:dark:bg-slate-900 lg:rounded-3xl lg:border lg:border-slate-200 lg:dark:border-slate-800 lg:shadow-sm lg:p-4"
            : "lg:bg-white lg:dark:bg-slate-900 lg:rounded-3xl lg:border lg:border-slate-200 lg:dark:border-slate-800 lg:shadow-sm lg:p-4"
        }
      >
        <ReportListNav
          catalog={center.catalog}
          selectedId={selected?.id}
          recentReports={center.recentReports}
          onSelect={center.selectReport}
        />
      </aside>

      {selected && (
        <ReportPanel
          key={selected.id}
          report={selected}
          rows={center.rows}
          isLoading={center.isLoading}
          loadFailed={center.loadFailed}
          filters={filters}
          onFiltersChange={center.setFilters}
          takesDateRange={center.takesDateRange}
          takesSalesFilters={center.takesSalesFilters}
          freshness={center.freshness}
          generatedLine={generatedLine}
          currencyCode={storeProfile?.currency}
          canViewCost={center.canViewCost}
          canExport={center.canExport}
          isExporting={center.exporting}
          onExport={(action) => void center.runExport(action)}
          onRowClick={
            drilldownColumn
              ? (row) => void saleDrilldown.openByReference(row[drilldownColumn])
              : undefined
          }
          onBack={() => center.selectReport(null)}
        />
      )}

      {saleDrilldown.sale && (
        <TransactionDetailsDialog
          sale={saleDrilldown.sale}
          open
          onOpenChange={(open) => !open && saleDrilldown.close()}
        />
      )}
    </div>
  );
}

import { useState } from "react";
import { toast } from "sonner";
import { useBIData } from "@/lib/hooks/use-bi-data";
import { useReportExport } from "@/lib/hooks/use-report-export";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { REPORT_CONFIG, type ReportId } from "@/lib/constants/report-config";
import { defaultReportRange, toQueryRange } from "@/lib/utils/date-range";
import type { ReportAction } from "@/lib/hooks/use-report-center";
import type { ReportFiltersValue } from "@/components/reports/report-filters-bar";

// All business logic for the Analytics/BI dashboard:
// Rationale: docs/CLIENT_LIB_COMMENTS.md#hooks-use-business-intelligence-dashboard-ts-L9
const EXPORTABLE_TABS: ReportId[] = ["sales", "profit-loss", "stock_batches", "customers"];

export function useBusinessIntelligenceDashboard(initialTab = "sales") {
  const [filters, setFilters] = useState<ReportFiltersValue>(() => ({ dateRange: defaultReportRange() }));
  // Owned here rather than left to Tabs' own defaultValue, so the data layer
  // can gate the reads that only feed one tab - see useBIData.
  const [activeTab, setActiveTab] = useState(initialTab);
  const [exporting, setExporting] = useState(false);
  const canViewCost = useHasPermission("view_cost_fields");
  const { exportReportCsv, downloadReportPdf, printReport } = useReportExport({ canViewCost });

  const exportReportId = EXPORTABLE_TABS.find((id) => id === activeTab);
  const exportLabel = exportReportId ? REPORT_CONFIG[exportReportId].label : null;

  const handleExportReports = async (action: ReportAction) => {
    if (!exportReportId) return;
    setExporting(true);
    try {
      // toQueryRange(), not manual "T00:00:00.000Z"/"T23:59:59.999Z" string concatenation:
      // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-hooks-use-business-intelligence-dashboard-ts-L27
      const { from, to } = toQueryRange(filters.dateRange);
      const salesFilters = { staffId: filters.staffId, paymentMethod: filters.paymentMethod };
      if (action === "csv") await exportReportCsv(exportReportId, from, to, salesFilters);
      else if (action === "pdf") await downloadReportPdf(exportReportId, from, to, salesFilters);
      else await printReport(exportReportId, from, to, salesFilters);
      if (action !== "print") toast.success("Export successful", { description: "Your file has been downloaded." });
    } catch (err) {
      console.error(err);
      toast.error("Export failed", {
        description: "Something went wrong generating the report.",
      });
    } finally {
      setExporting(false);
    }
  };

  const biData = useBIData(
    filters.dateRange,
    {
      staffId: filters.staffId,
      paymentMethod: filters.paymentMethod,
    },
    activeTab,
  );

  return {
    ...biData,
    filters,
    setFilters,
    activeTab,
    setActiveTab,
    exporting,
    exportLabel,
    handleExportReports,
  };
}

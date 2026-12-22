"use client";

import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Upload, Download, History } from "lucide-react";
import {
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu";
import { LoadingOverlay } from "@/components/ui/loading-overlay";
import { generateReportPdfBlob } from "@/lib/utils/report-pdf";
import { downloadBlob } from "@/lib/utils/download-blob";
import {
  buildExportBlob,
  buildExportRows,
} from "@/lib/utils/product-import-export";
import {
  getProductsForExport,
  type ExportableProduct,
} from "@/lib/db/queries/product-export";
import { useStore } from "@/lib/context/store-context";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { ImportMappingDialog } from "./import-mapping-dialog";
import { ImportHistoryDialog } from "./import/import-history-dialog";
import { ExportColumnsDialog } from "./export-columns-dialog";
import { buildExportFilename } from "@/lib/utils/export-filename";

type ExportFormat = "csv" | "xlsx" | "pdf";

interface ImportExportActionsProps {
  onImported: () => void;
  // The catalog table's currently-filtered product ids (search/category/ status), so Export defaults to "what's on screen" i…
  // Rationale: docs/CLIENT_COMMENTS.md#block-components-stock-batch-import-export-toolbar-tsx-L34
  filteredProductIds?: string[];
}

/** Lets the loading overlay actually paint before the next (synchronous)
 * step starts - otherwise the browser never gets a chance to render it. */
function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

export function useImportExportActions({
  onImported,
  filteredProductIds,
}: ImportExportActionsProps): {
  menuItems: ReactNode;
  renderSheetItems: (onAction: () => void) => ReactNode;
  overlays: ReactNode;
} {
  const { storeProfile } = useStore();
  const canManageProducts = useHasPermission("manage_products");
  const canExportProductList = useHasPermission("export_product_list");
  const canViewCost = useHasPermission("view_cost_fields");
  const [showImport, setShowImport] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showColumnPicker, setShowColumnPicker] = useState(false);
  const [pendingFormat, setPendingFormat] = useState<ExportFormat | null>(null);
  const [stage, setStage] = useState<{
    message: string;
    progress: number;
  } | null>(null);
  const isFiltered = filteredProductIds !== undefined;

  // Updates the overlay and yields a frame so it actually paints before the next step runs.
  // Rationale: docs/CLIENT_COMMENTS.md#block-components-stock-batch-import-export-toolbar-tsx-L61
  const setProgress = async (message: string, progress: number) => {
    setStage({ message, progress });
    await nextFrame();
  };

  const runExport = async (
    format: ExportFormat,
    columns: (keyof ExportableProduct)[],
  ) => {
    await setProgress("Fetching products...", 10);
    try {
      const products = await getProductsForExport(filteredProductIds);

      if (format === "pdf") {
        await setProgress("Preparing data...", 35);
        const { headers, rows } = buildExportRows(products, columns, canViewCost);
        await setProgress("Rendering PDF...", 60);
        const blob = await generateReportPdfBlob({
          storeName: storeProfile?.name || "",
          title: "Product Export",
          subtitle: isFiltered
            ? `${products.length} filtered product(s)`
            : `${products.length} product(s)`,
          headers,
          rows,
        });
        downloadBlob(
          blob,
          buildExportFilename({
            kind: "Products",
            extension: "pdf",
            storeName: storeProfile?.name,
          }),
        );
      } else {
        await setProgress(
          format === "csv" ? "Building CSV..." : "Building spreadsheet...",
          60,
        );
        const blob = await buildExportBlob(products, columns, format, canViewCost);
        downloadBlob(
          blob,
          buildExportFilename({
            kind: "Products",
            extension: format,
            storeName: storeProfile?.name,
          }),
        );
      }

      await setProgress("Done", 100);
      toast.success(
        isFiltered
          ? `Exported ${products.length} filtered product(s)`
          : `Exported ${products.length} product(s)`,
      );
      // Brief pause so "100%" is actually visible instead of vanishing the
      // instant it's reached.
      await new Promise((resolve) => setTimeout(resolve, 400));
    } finally {
      setStage(null);
    }
  };

  const handleExportClick = (format: ExportFormat) => {
    setPendingFormat(format);
    setShowColumnPicker(true);
  };

  const menuItems = (
    <>
      {canManageProducts && (
        <>
          <DropdownMenuItem onSelect={() => setShowImport(true)}>
            <Upload className="h-3.5 w-3.5" />
            Import products from a file
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setShowHistory(true)}>
            <History className="h-3.5 w-3.5" />
            Import history
          </DropdownMenuItem>
        </>
      )}
      {canExportProductList && (
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Download className="h-3.5 w-3.5" />
            Export product list
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            {isFiltered && (
              <div className="px-2 py-1.5 text-[11px] text-muted-foreground">
                Filter active: exports {filteredProductIds.length} shown product
                {filteredProductIds.length === 1 ? "" : "s"}
              </div>
            )}
            <DropdownMenuItem onSelect={() => handleExportClick("csv")}>
              Export as CSV
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => handleExportClick("xlsx")}>
              Export as XLSX
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => handleExportClick("pdf")}>
              Export as PDF
            </DropdownMenuItem>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      )}
    </>
  );

  const renderSheetItems = (onAction: () => void) => (
    <>
      {canManageProducts && (
        <>
          <button
            type="button"
            onClick={() => {
              onAction();
              setShowImport(true);
            }}
            className="w-full flex items-center gap-3 rounded-xl px-3 py-3 text-left text-sm font-medium text-foreground hover:bg-muted/60 transition-colors"
          >
            <Upload className="h-4 w-4 text-muted-foreground shrink-0" />
            <span>Import products from a file</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onAction();
              setShowHistory(true);
            }}
            className="w-full flex items-center gap-3 rounded-xl px-3 py-3 text-left text-sm font-medium text-foreground hover:bg-muted/60 transition-colors"
          >
            <History className="h-4 w-4 text-muted-foreground shrink-0" />
            <span>Import history</span>
          </button>
        </>
      )}
      {canExportProductList && (
        <div className="rounded-xl px-3 py-2.5 space-y-2">
          <div className="flex items-center gap-3 text-sm font-medium text-foreground">
            <Download className="h-4 w-4 text-muted-foreground shrink-0" />
            <span>Export product list</span>
          </div>
          {isFiltered && (
            <p className="pl-7 text-xs text-muted-foreground">
              Filter active: exports {filteredProductIds.length} shown product
              {filteredProductIds.length === 1 ? "" : "s"}
            </p>
          )}
          <div className="pl-7 grid grid-cols-3 gap-2">
            {(["csv", "xlsx", "pdf"] as const).map((fmt) => (
              <button
                key={fmt}
                type="button"
                aria-label={`Export as ${fmt.toUpperCase()}`}
                onClick={() => {
                  onAction();
                  handleExportClick(fmt);
                }}
                className="rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs font-medium text-foreground hover:bg-muted/60 transition-colors"
              >
                {fmt.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );

  const overlays = (
    <>
      {stage && (
        <LoadingOverlay message={stage.message} progress={stage.progress} />
      )}
      <ImportMappingDialog
        open={showImport}
        onOpenChange={setShowImport}
        onImported={onImported}
      />
      {showHistory && (
        <ImportHistoryDialog
          open={showHistory}
          onOpenChange={setShowHistory}
          onChanged={onImported}
        />
      )}
      <ExportColumnsDialog
        open={showColumnPicker}
        onOpenChange={setShowColumnPicker}
        onConfirm={(columns) => {
          if (pendingFormat) void runExport(pendingFormat, columns);
          setPendingFormat(null);
        }}
      />
    </>
  );

  return { menuItems, renderSheetItems, overlays };
}

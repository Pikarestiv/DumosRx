import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { saveBlob } from "@/lib/admin-metrics-export";
import {
  CATALOG_EXPORT_READY,
  catalogExportError,
  catalogExportFileName,
  fetchCatalogExportRows,
  type CatalogExportOptions,
  type CatalogExportProgress,
} from "@/lib/catalog-export";
import { buildCatalogCsv } from "@/lib/catalog-csv";
import { buildCatalogWorkbook } from "@/lib/catalog-xlsx";
import type { CatalogFilters } from "@/lib/types/admin-catalog";

export function useCatalogExport() {
  const controller = useRef<AbortController | null>(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<CatalogExportProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cancel = useCallback(() => controller.current?.abort(), []);
  useEffect(() => cancel, [cancel]);

  const start = useCallback(async (filters: CatalogFilters, options: CatalogExportOptions): Promise<boolean> => {
    if (controller.current) return false;
    const current = new AbortController();
    controller.current = current;
    setRunning(true);
    setError(null);
    setProgress(null);
    try {
      const { columns, rows } = await fetchCatalogExportRows(filters, options, current.signal, setProgress);
      const file = options.format === "csv" ? buildCatalogCsv(columns, rows) : await buildCatalogWorkbook(columns, rows);
      if (current.signal.aborted) return false;
      saveBlob(file, catalogExportFileName(options.format));
      toast.success(CATALOG_EXPORT_READY);
      return true;
    } catch (caught) {
      if (!current.signal.aborted) setError(catalogExportError(caught));
      return false;
    } finally {
      controller.current = null;
      setRunning(false);
      setProgress(null);
    }
  }, []);

  return { start, cancel, running, progress, error, clearError: () => setError(null) };
}

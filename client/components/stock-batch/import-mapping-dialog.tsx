"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ResponsiveModal, ResponsiveModalBody } from "@/components/ui/responsive-modal";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { Progress } from "@/components/ui/progress";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { AlertTriangle } from "lucide-react";
import { ImportDropZone } from "./import-drop-zone";
import { ImportPreviewStep } from "./import/import-preview-step";
import { ImportResultStep } from "./import/import-result-step";
import { useAuth } from "@/lib/context/auth-context";
import { useImportPlan } from "@/lib/hooks/use-import-plan";
import { useImportRun } from "@/lib/hooks/use-import-run";
import { getLastSyncTime } from "@/lib/storage-keys";
import { sync as runCloudSync } from "@/lib/db/sync-engine";
import { isSyncStale } from "@/lib/product-import/import-report";
import {
  readWorkbookFile,
  parseWorkbookSheet,
  detectColumnMapping,
  mapRowWithIssues,
  FIELD_LABELS,
  type ColumnMapping,
  type ParsedWorkbook,
  type ProductField,
} from "@/lib/utils/product-import-export";
import {
  computeFileSha256,
  findPreviousImportBySha256,
  type PreviousImportRun,
} from "@/lib/db/queries/product-import";
import type { PlannedRowInput } from "@/lib/product-import/types";

type Step =
  | "pick-file"
  | "pick-sheet"
  | "map-columns"
  | "preview"
  | "importing"
  | "result";

interface ImportMappingDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: () => void;
}

const FIELD_OPTIONS = Object.values(FIELD_LABELS);
const LABEL_TO_FIELD: Record<string, ProductField> = Object.fromEntries(
  Object.entries(FIELD_LABELS).map(([field, label]) => [label, field as ProductField]),
);

const STEP_HEADINGS: Record<Step, string> = {
  "pick-file": "Select spreadsheet",
  "pick-sheet": "Select sheet",
  "map-columns": "Map columns",
  preview: "Preview import",
  importing: "Importing products",
  result: "Import complete",
};

export function ImportMappingDialog({
  open,
  onOpenChange,
  onImported,
}: ImportMappingDialogProps) {
  const [step, setStep] = useState<Step>("pick-file");
  const [workbook, setWorkbook] = useState<ParsedWorkbook | null>(null);
  const [fileName, setFileName] = useState("");
  const [fileSha256, setFileSha256] = useState("");
  const [sheetName, setSheetName] = useState("");
  const [previousRun, setPreviousRun] = useState<PreviousImportRun | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [sheetRows, setSheetRows] = useState<number[]>([]);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [updateStockForMatched, setUpdateStockForMatched] = useState(false);
  const [syncingNow, setSyncingNow] = useState(false);
  const [syncStale, setSyncStale] = useState(() => isSyncStale(getLastSyncTime()));
  const headingRef = useRef<HTMLHeadingElement>(null);
  const { user } = useAuth();

  useEffect(() => {
    if (open) {
      headingRef.current?.focus();
    }
  }, [step, open]);

  const plannedInputs: PlannedRowInput[] = useMemo(() => {
    if (step !== "preview" && step !== "importing" && step !== "result") return [];
    return rows.map((raw, i) => {
      const sheetRow = sheetRows[i] ?? i + 2;
      const { row, issues } = mapRowWithIssues(raw, mapping, sheetRow);
      return { sheetRow, row: row ?? { name: "" }, issues };
    });
  }, [step, rows, sheetRows, mapping]);

  const hasLotColumn = useMemo(
    () => Object.values(mapping).includes("batch_number"),
    [mapping],
  );

  const {
    plan,
    loadingIndex,
    refreshIndex,
    toggleLine,
    toggleRow,
    toggleCopy,
    setFieldChoice,
    toggleSuggestion,
    resetOverrides,
  } = useImportPlan(
    plannedInputs,
    { updateStockForMatched, hasLotColumn },
    step === "preview",
  );

  const { progress, result, run, retryRecounts, resetRun } = useImportRun();

  const handleSyncNow = async () => {
    setSyncingNow(true);
    try {
      const res = await runCloudSync(true);
      if (!res.success && res.error) {
        toast.error(typeof res.error === "string" ? res.error : "Sync failed");
      }
      setSyncStale(isSyncStale(getLastSyncTime()));
      await refreshIndex();
    } finally {
      setSyncingNow(false);
    }
  };

  const reset = () => {
    setStep("pick-file");
    setWorkbook(null);
    setFileName("");
    setFileSha256("");
    setSheetName("");
    setPreviousRun(null);
    setHeaders([]);
    setRows([]);
    setSheetRows([]);
    setMapping({});
    setUpdateStockForMatched(false);
    resetOverrides();
    resetRun();
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && step === "importing") return;
    if (!next) reset();
    onOpenChange(next);
  };

  const loadSheet = (wb: ParsedWorkbook, name: string) => {
    const parsed = parseWorkbookSheet(wb, name);
    setSheetName(name);
    setHeaders(parsed.headers);
    setRows(parsed.rows);
    setSheetRows(parsed.sheetRows);
    setMapping(detectColumnMapping(parsed.headers));
    setStep("map-columns");
  };

  const handleFile = async (file: File) => {
    try {
      const [wb, bytes] = await Promise.all([readWorkbookFile(file), file.arrayBuffer()]);
      const sha256 = await computeFileSha256(bytes);
      const prev = await findPreviousImportBySha256(sha256);
      setFileName(file.name);
      setFileSha256(sha256);
      setPreviousRun(prev);
      setWorkbook(wb);
      if (wb.sheetNames.length > 1) {
        setStep("pick-sheet");
      } else {
        loadSheet(wb, wb.sheetNames[0]);
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Couldn't read that file. Please check the format and try again.",
      );
    }
  };

  const runImport = async () => {
    setStep("importing");
    try {
      await run(plan, {
        updateStockForMatched,
        performedBy: user?.id ?? null,
        fileName,
        fileSha256,
        sheetName,
        rowCount: rows.length,
        deviceLabel: "Unnamed device",
      });
      setStep("result");
      onImported();
    } catch (err) {
      console.error("Failed to import products:", err);
      toast.error("Import failed. No changes were saved.");
      setStep("preview");
    }
  };

  const allowOutsideDismiss = step === "pick-file" || step === "result";

  return (
    <ResponsiveModal
      open={open}
      onOpenChange={handleOpenChange}
      dismissOnOutsideClick={allowOutsideDismiss}
      swipeToDismiss={allowOutsideDismiss}
      title="Import products"
      className={step === "preview" ? "sm:max-w-5xl flex flex-col" : "sm:max-w-2xl"}
      description="Bring your product list in from a spreadsheet. We'll preview every change before anything is saved."
    >
      <div className="flex flex-col flex-1 min-h-0 gap-3 pt-1">
        <h3 ref={headingRef} tabIndex={-1} className="sr-only">
          {STEP_HEADINGS[step]}
        </h3>

        {step === "pick-file" && (
          <ImportDropZone
            onFile={(file) => void handleFile(file)}
            onReject={(message) => toast.error(message)}
          />
        )}

        {step === "pick-sheet" && workbook && (
          <>
            <p className="text-sm text-muted-foreground">
              This file has {workbook.sheetNames.length} sheets. Select the one with your product list.
            </p>
            <Combobox
              options={workbook.sheetNames}
              value=""
              placeholder="Select a sheet"
              onChange={(name) => loadSheet(workbook, name)}
            />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={reset}>Back</Button>
            </div>
          </>
        )}

        {step === "map-columns" && (
          <>
            <p className="text-sm text-muted-foreground">
              We matched {Object.values(mapping).filter((f) => f !== "ignore").length} of {headers.length} columns automatically. Review or correct any below.
            </p>
            {!Object.values(mapping).includes("quantity") && (
              <div className="flex gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                <p className="text-amber-900 dark:text-amber-200">
                  No column is mapped to <span className="font-semibold">Stock Quantity</span>, so every product will be imported with no stock. Map it below if your file has quantities.
                </p>
              </div>
            )}
            <ResponsiveModalBody className="flex-none max-h-80 flex flex-col gap-2">
              {headers.map((header) => (
                <div key={header} className="grid grid-cols-2 gap-3 items-center">
                  <span className="text-sm truncate" title={header}>{header}</span>
                  <Combobox
                    options={FIELD_OPTIONS}
                    value={FIELD_LABELS[mapping[header]]}
                    onChange={(label) =>
                      setMapping((prev) => ({ ...prev, [header]: LABEL_TO_FIELD[label] }))
                    }
                  />
                </div>
              ))}
            </ResponsiveModalBody>
            <p className="text-xs text-muted-foreground">
              {rows.length} row(s) will be previewed; rows without a mapped Product Name are skipped.
            </p>
            <div className="flex items-start gap-2 rounded-md border border-border p-3">
              <Checkbox
                id="update-stock-for-matched"
                checked={updateStockForMatched}
                onCheckedChange={(checked) => setUpdateStockForMatched(checked === true)}
                className="mt-0.5"
              />
              <div className="grid gap-1">
                <Label htmlFor="update-stock-for-matched" className="text-sm font-medium cursor-pointer">
                  Also update stock for existing products
                </Label>
                <p className="text-xs text-muted-foreground">
                  Off by default so re-importing the same file never double-counts stock.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => (workbook && workbook.sheetNames.length > 1 ? setStep("pick-sheet") : reset())}>
                Back
              </Button>
              <Button onClick={() => setStep("preview")}>Preview {rows.length} Row(s)</Button>
            </div>
          </>
        )}

        {step === "preview" && (
          <ImportPreviewStep
            plan={plan}
            totalRows={rows.length}
            loadingIndex={loadingIndex}
            syncingNow={syncingNow}
            updateStockForMatched={updateStockForMatched}
            syncStale={syncStale}
            previousRun={previousRun}
            onSyncNow={() => void handleSyncNow()}
            onToggleLine={toggleLine}
            onToggleRow={toggleRow}
            onToggleCopy={toggleCopy}
            onFieldChoice={setFieldChoice}
            onToggleSuggestion={toggleSuggestion}
            onBack={() => {
              resetOverrides();
              setStep("map-columns");
            }}
            onConfirmImport={() => void runImport()}
          />
        )}

        {step === "importing" && (
          <div className="flex flex-col gap-3 py-4">
            <p className="text-sm text-muted-foreground">
              Importing {progress.completed} of {progress.total} products
            </p>
            <Progress value={progress.total > 0 ? (progress.completed / progress.total) * 100 : 0} />
          </div>
        )}

        {step === "result" && result && (
          <ImportResultStep
            plan={plan}
            result={result}
            updateStockForMatched={updateStockForMatched}
            onRetryRecounts={() => void retryRecounts(user?.id ?? null)}
            onDone={() => handleOpenChange(false)}
          />
        )}
      </div>
    </ResponsiveModal>
  );
}

import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import type { DuplicateReport } from "@/lib/db/queries/product-import";

const MOSTLY_COPIES_RATIO = 0.5;

interface ImportDuplicatesConfirmProps {
  report: DuplicateReport;
  totalRows: number;
  skipCopies: boolean;
  onSkipCopiesChange: (skip: boolean) => void;
  onBack: () => void;
  onImport: () => void;
}

export function ImportDuplicatesConfirm({
  report,
  totalRows,
  skipCopies,
  onSkipCopiesChange,
  onBack,
  onImport,
}: ImportDuplicatesConfirmProps) {
  const copies = report.exactCopyIndexes.length;
  const mostlyCopies = copies / totalRows >= MOSTLY_COPIES_RATIO;
  return (
    <>
      {mostlyCopies && (
        <div className="flex items-start gap-2 rounded-md border border-red-300 bg-red-50 dark:bg-red-950/30 dark:border-red-900 p-3">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-500" />
          <p className="text-sm">
            <strong>{copies}</strong> of the {totalRows} rows are exact copies of an earlier row. This file may
            repeat itself, and importing every row would double your stock.
          </p>
        </div>
      )}
      {report.batchNames.length > 0 && (
        <div className="flex flex-col gap-2">
          <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-900 p-3">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-500" />
            <p className="text-sm">
              <strong>{report.batchNames.length}</strong> product name(s) appear more than once with different
              quantities, prices or expiry dates. We will create one product and a separate stock batch for each
              row. Check these really are separate batches.
            </p>
          </div>
          <div className="flex flex-col gap-1 max-h-32 overflow-y-auto text-xs text-muted-foreground">
            {report.batchNames.map((name) => (
              <div key={name} className="truncate" title={name}>
                {name}
              </div>
            ))}
          </div>
        </div>
      )}
      {copies > 0 && (
        <div className="flex items-center gap-2">
          <Checkbox id="skip-exact-copies" checked={skipCopies} onCheckedChange={(v) => onSkipCopiesChange(v === true)} />
          <Label htmlFor="skip-exact-copies" className="text-sm cursor-pointer">
            Skip the {copies} row(s) that exactly repeat an earlier row
          </Label>
        </div>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onBack}>
          Back
        </Button>
        <Button onClick={onImport}>Import</Button>
      </div>
    </>
  );
}

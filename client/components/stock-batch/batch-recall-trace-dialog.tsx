"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertOctagon,
  ArrowLeft,
  Phone,
  Receipt,
  Search,
  ShieldAlert,
  UserCheck,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { queryKeys } from "@/lib/query-keys";
import {
  getBatchTraceabilityReport,
  searchTraceableBatches,
} from "@/lib/db/queries/batch-traceability";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { formatDateSafe } from "@/lib/utils/date-utils";
import { ProductName } from "@/components/ui/product-name";

interface BatchRecallTraceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialBatchId?: string | null;
}

export function BatchRecallTraceDialog({
  open,
  onOpenChange,
  initialBatchId = null,
}: BatchRecallTraceDialogProps) {
  const canViewSalesHistory = useHasPermission("view_sales_history");
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(
    initialBatchId,
  );
  const [searchTerm, setSearchTerm] = useState("");

  const [syncedInitial, setSyncedInitial] = useState(initialBatchId);
  if (syncedInitial !== initialBatchId) {
    setSyncedInitial(initialBatchId);
    setSelectedBatchId(initialBatchId);
  }

  const { data: matches, isLoading: searching } = useQuery({
    ...queryKeys.stockBatches.batchSearch(searchTerm),
    queryFn: () => searchTraceableBatches(searchTerm),
    enabled: open && !selectedBatchId,
  });

  const { data: report, isLoading: loadingReport } = useQuery({
    ...queryKeys.stockBatches.batchTraceability(selectedBatchId),
    queryFn: () => getBatchTraceabilityReport(selectedBatchId!),
    enabled: open && Boolean(selectedBatchId),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[580px] p-0 gap-0 overflow-hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl">
        <DialogHeader className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            {selectedBatchId && !initialBatchId && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Back to batch search"
                onClick={() => setSelectedBatchId(null)}
                className="h-8 w-8 rounded-full shrink-0"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              </Button>
            )}
            <div className="h-9 w-9 rounded-2xl bg-destructive/10 text-destructive flex items-center justify-center shrink-0">
              <ShieldAlert className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <DialogTitle className="text-[17px] font-bold text-foreground">
                Batch Recall &amp; Customer Traceability
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                Trace any lot number to remaining shelf stock and every customer receipt.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="p-5 max-h-[72vh] overflow-y-auto space-y-4">
          {!selectedBatchId ? (
            <div className="space-y-3">
              <div className="relative">
                <Search
                  className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none"
                  aria-hidden="true"
                />
                <Input
                  autoFocus
                  placeholder="Enter batch / lot number or product name..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pl-9 h-10 text-[13px]"
                />
              </div>

              {searching ? (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  Searching batches...
                </p>
              ) : !matches || matches.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  No matching stock batches found.
                </p>
              ) : (
                <div className="divide-y divide-border border border-border rounded-2xl overflow-hidden">
                  {matches.map((item) => (
                    <button
                      key={item.batchId}
                      type="button"
                      onClick={() => setSelectedBatchId(item.batchId)}
                      className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-muted/50 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold text-foreground truncate">
                          <ProductName name={item.productName} />
                        </div>
                        <div className="text-[11.5px] text-muted-foreground">
                          Lot #{item.batchNumber}
                          {item.expiryDate
                            ? ` · Exp ${formatDateSafe(item.expiryDate, "dd/MM/yyyy", item.expiryDate)}`
                            : ""}
                          {item.supplierName ? ` · ${item.supplierName}` : ""}
                        </div>
                      </div>
                      <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-muted text-foreground shrink-0">
                        {item.remainingQuantity} left
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : loadingReport ? (
            <p className="py-8 text-center text-xs text-muted-foreground">
              Tracing batch allocations across sales and prescriptions...
            </p>
          ) : !report ? (
            <p className="py-8 text-center text-xs text-muted-foreground">
              Batch record could not be found.
            </p>
          ) : (
            <div className="space-y-4">
              <div className="rounded-2xl border border-border bg-muted/30 p-3.5 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[14px] font-bold text-foreground">
                      <ProductName name={report.batch.productName} />
                    </div>
                    <div className="text-xs text-muted-foreground">
                      Lot #{report.batch.batchNumber}
                      {report.batch.supplierName ? ` · Supplier: ${report.batch.supplierName}` : ""}
                      {report.batch.expiryDate
                        ? ` · Exp: ${formatDateSafe(report.batch.expiryDate, "dd/MM/yyyy", report.batch.expiryDate)}`
                        : ""}
                    </div>
                  </div>
                </div>

                {report.batch.remainingQuantity > 0 && (
                  <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-300 font-medium">
                    <AlertOctagon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                      Quarantine action: {report.batch.remainingQuantity} {report.batch.baseUnit} still on shelf
                      {report.batch.location ? ` (${report.batch.location})` : ""}.
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2 pt-1 text-center">
                  <div className="rounded-xl bg-card border border-border p-2">
                    <div className="text-[10.5px] uppercase text-muted-foreground font-semibold">
                      Dispensed
                    </div>
                    <div className="text-[15px] font-bold text-foreground">
                      {report.totalDispensedUnits} {report.batch.baseUnit}
                    </div>
                    {report.totalReturnedUnits > 0 && (
                      <div className="text-[11px] text-muted-foreground">
                        {report.totalReturnedUnits} returned
                      </div>
                    )}
                  </div>
                  <div className="rounded-xl bg-card border border-border p-2">
                    <div className="text-[10.5px] uppercase text-muted-foreground font-semibold">
                      Reachable Patients
                    </div>
                    <div className="text-[15px] font-bold text-emerald-600 dark:text-emerald-400">
                      {report.identifiedCustomersCount}
                    </div>
                  </div>
                  <div className="rounded-xl bg-card border border-border p-2">
                    <div className="text-[10.5px] uppercase text-muted-foreground font-semibold">
                      Walk-in Receipts
                    </div>
                    <div className="text-[15px] font-bold text-foreground">
                      {report.walkInReceiptsCount}
                    </div>
                  </div>
                </div>
              </div>

              {!canViewSalesHistory ? (
                <p className="py-4 text-center text-xs text-muted-foreground">
                  Sales history permission is required to view individual customer receipts.
                </p>
              ) : report.records.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  Zero units from this batch have been sold to customers yet.
                </p>
              ) : (
                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Recipient Sales ({report.totalReceipts})
                  </div>
                  <div className="divide-y divide-border border border-border rounded-2xl overflow-hidden">
                    {report.records.map((rec) => (
                      <div
                        key={rec.saleId}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs bg-card"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {rec.isIdentified ? (
                              <UserCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
                            ) : (
                              <Receipt className="h-3.5 w-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
                            )}
                            <span className="font-semibold text-foreground">
                              {rec.customerName}
                            </span>
                            <span className="text-muted-foreground">
                              · #{rec.transactionNumber}
                            </span>
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {formatDateSafe(rec.transactionDate, "dd/MM/yyyy HH:mm", "—")}
                            {rec.customerPhone ? ` · ${rec.customerPhone}` : ""}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {rec.customerPhone && (
                            <a
                              href={`tel:${rec.customerPhone}`}
                              aria-label={`Call ${rec.customerName}`}
                              className="inline-flex items-center gap-1 rounded-lg border border-primary/30 bg-primary/10 px-2 py-1 text-[11px] font-semibold text-primary hover:bg-primary/20"
                            >
                              <Phone className="h-3 w-3" aria-hidden="true" />
                              Call
                            </a>
                          )}
                          <span className="flex flex-col items-end">
                            <span className="font-bold text-foreground tabular-nums">
                              {rec.quantityDispensed} {report.batch.baseUnit}
                            </span>
                            {rec.quantityReturned > 0 && (
                              <span className="text-[11px] text-muted-foreground tabular-nums">
                                {rec.quantityReturned} returned
                              </span>
                            )}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

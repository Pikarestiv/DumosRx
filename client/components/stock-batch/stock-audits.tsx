"use client";

import { useState, useMemo, useRef, useEffect } from "react";
import { AuditLedgerStep } from "./audit-ledger-step";
import { AuditReviewStep } from "./audit-review-step";
import { AuditExportMenu } from "./audit-export-menu";
import { AuditPrintableSheet } from "./audit-printable-sheet";
import { ChevronLeft, CheckCircle2, Loader2 } from "lucide-react";
import { useSubmitStockAuditMutation } from "@/lib/hooks/use-stock-audit-mutation";
import { useAuth } from "@/lib/context/auth-context";
import { useStore } from "@/lib/context/store-context";
import { toast } from "sonner";
import { LoadingOverlay } from "@/components/ui/loading-overlay";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  hasUnsavedAuditEdits,
  selectAdjustedAuditItems,
  selectAuditSyncConflicts,
  selectCountedAuditItems,
  toStockAuditSubmissions,
} from "./audit-derivations";
import { AuditSyncConflictSummary } from "./audit-sync-conflict-notice";
import { useStockAuditDraftStore } from "@/lib/hooks/use-stock-audit-draft";
import { useCountFreshness } from "@/lib/hooks/use-count-freshness";
import { useAuditLedgerLens } from "@/lib/hooks/use-audit-ledger-lens";
import { useAuditSheetExport } from "@/lib/hooks/use-audit-sheet-export";
import { useAuditSheetSource } from "@/lib/hooks/use-audit-sheet-source";
import { isBlockedBySync } from "@/lib/hooks/use-pre-audit-sync";
import { useAuditCounting } from "@/lib/hooks/use-audit-counting";
import { useCloudAuditSession } from "@/lib/hooks/use-cloud-audit-session";
import { AuditCloudPill, AuditCloudInspectionBanner } from "./audit-cloud-banner";
import { useDatabase } from "@/lib/db/DatabaseProvider";

type AuditStep = "ledger" | "review" | "done";

export interface AuditItem {
  id: string;
  name: string;
  sku: string;
  barcode?: string;
  batchNumbers?: string[];
  locations?: string[];
  baseUnit?: string;
  bulkUnit?: string;
  unitsPerBulk?: number;
  category: string;
  systemQty: number;
  countedQty?: number;
  costPrice?: number;
  countedCostPrice?: number;
  lastBoughtPrice?: number;
  activeBatchCount?: number;
  sellingPrice?: number;
  countedSellingPrice?: number;
  counted?: boolean;
  baselineQty?: number;
  syncConflictPreviousQty?: number;
  countedAt?: string;
  lastAuditedAt?: string | null;
  reason?: string;
  isDeleted?: boolean;
}

const STEP_WIDTH = (step: AuditStep) =>
  step === "ledger" ? "w-full max-w-[1280px]" : "w-full max-w-[560px]";
const PRIMARY_BUTTON =
  "w-full bg-primary text-white border-0 py-3.5 rounded-xl text-[14px] font-bold cursor-pointer hover:bg-primary/90 transition-colors";

export function StockAudits({ onClose }: { onClose: () => void }) {
  const { user } = useAuth();
  const { storeProfile } = useStore();
  const storeName = storeProfile?.name || "";
  const [step, setStep] = useState<AuditStep>("ledger");
  const { isLoading, presync, rawProducts, syncSummary, dismissSyncSummary, recordCountDuringSync } =
    useAuditSheetSource();
  const items = useStockAuditDraftStore((state) => state.items);
  const clearDraft = useStockAuditDraftStore((state) => state.clearDraft);
  const [showDiscardDialog, setShowDiscardDialog] = useState(false);
  const [showResetDialog, setShowResetDialog] = useState(false);

  const ledger = useAuditLedgerLens(items);
  const { countRow, cancelPendingCounts, updateLedgerItem } = useAuditCounting();

  const cloud = useCloudAuditSession(storeProfile?.id || null);
  const { initSession, session: cloudSession, isReadOnly: cloudIsReadOnly, queueSync } = cloud;
  const cloudInitialized = useRef(false);
  const { isReadOnlyTab } = useDatabase();
  const isReadOnly = cloudIsReadOnly || isReadOnlyTab;

  useEffect(() => {
    if (!cloudInitialized.current && items.length > 0) {
      cloudInitialized.current = true;
      void initSession(items);
    }
  }, [items, initSession]);

  useEffect(() => {
    if (cloudSession && !isReadOnly) {
      queueSync(items);
    }
  }, [items, cloudSession, isReadOnly, queueSync]);

  const countedItems = useMemo(() => selectCountedAuditItems(items), [items]);
  const syncConflicts = useMemo(() => selectAuditSyncConflicts(items), [items]);
  const adjustedItems = useMemo(
    () => selectAdjustedAuditItems(countedItems),
    [countedItems],
  );
  const countedProductIds = useMemo(
    () => (countedItems.length > 0 ? countedItems.map((i) => i.id) : undefined),
    [countedItems],
  );
  const freshness = useCountFreshness(countedProductIds);
  const [staleAcknowledged, setStaleAcknowledged] = useState(false);
  const [submittedSummary, setSubmittedSummary] = useState<{ counted: number; adjusted: number } | null>(null);

  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const sheetExport = useAuditSheetExport(
    { exportItems: ledger.exportItems, lens: ledger.lens, totalCount: items.length },
    storeName,
  );

  const submitAuditMutation = useSubmitStockAuditMutation();
  const isSubmitting = submitAuditMutation.isPending;

  const submitAudit = () => {
    if (isSubmitting || isReadOnly) return;
    submitAuditMutation.mutate(
      {
        items: toStockAuditSubmissions(adjustedItems),
        performedBy: user?.id || null,
      },
      {
        onSuccess: (auditIds) => {
          setSubmittedSummary({
            counted: countedItems.length,
            adjusted: adjustedItems.length,
          });
          void cloud.complete(auditIds?.[0] || null);
          clearDraft();
          setStep("done");
        },
        onError: (error) => {
          console.error("Failed to submit stock audit:", error);
          toast.error("Failed to save the cycle count. Please try again.");
        },
      },
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-background w-full fixed-visual-viewport">
      <ConfirmDialog
        open={showDiscardDialog}
        onOpenChange={setShowDiscardDialog}
        title="Leave this cycle count?"
        description={`${adjustedItems.length} row(s) have been edited but not submitted yet. They stay saved on this device, so reopening Cycle Count picks up exactly where you left off. Counted quantities have not been posted to stock yet; any cost or selling price you changed from this sheet was saved immediately and permanently, and leaving does not undo it.`}
        confirmLabel="Leave count"
        cancelLabel="Keep counting"
        variant="default"
        onConfirm={() => {
          setShowDiscardDialog(false);
          onClose();
        }}
      />

      <ConfirmDialog
        open={showResetDialog}
        onOpenChange={setShowResetDialog}
        title="Start this count over?"
        description={`Every tick and figure entered so far is cleared and the sheet reloads at the system's current stock levels${adjustedItems.length > 0 ? ` — including ${adjustedItems.length} edited row(s)` : ""}. Nothing already submitted is affected, and cost or selling prices changed from this sheet were saved immediately and permanently, so starting over does not undo them.`}
        confirmLabel="Start over"
        cancelLabel="Keep counting"
        variant="destructive"
        onConfirm={() => {
          setShowResetDialog(false);
          cancelPendingCounts();
          clearDraft();
          ledger.resetLens();
          void cloud.abandon("Started over");
        }}
      />

      {sheetExport.printStage && (
        <LoadingOverlay
          message={sheetExport.printStage.message}
          progress={sheetExport.printStage.progress}
          onCancel={sheetExport.handleCancelPdfDownload}
        />
      )}

      <AuditPrintableSheet
        sheet={sheetExport.printSheet}
        storeName={storeName}
        sheetRef={sheetExport.printableRef}
      />

      <div
        className="flex items-center gap-3 px-4 md:px-6 pb-4 md:pb-5 border-b border-border bg-card"
        style={{ paddingTop: "calc(var(--tauri-top, env(safe-area-inset-top, 0px)) + 1rem)" }}
      >
        <button
          type="button"
          aria-label="Back"
          className="w-8 h-8 md:w-[38px] md:h-[38px] rounded-[10px] bg-muted/30 flex items-center justify-center cursor-pointer text-muted-foreground shrink-0 hover:bg-muted hover:border hover:border-border transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
          onClick={() => {
            if (step === "review") setStep("ledger");
            else if (step === "ledger" && hasUnsavedAuditEdits(items))
              setShowDiscardDialog(true);
            else onClose();
          }}
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
        <div>
          <div className="text-[14px] md:text-[15px] font-semibold">
            Cycle Count
          </div>
        <div className="text-[11px] md:text-[11.5px] text-muted-foreground">
            {step === "ledger" ? "Count items" : step === "review" ? "Review" : "Finished"}
          </div>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {step === "ledger" && (
            <AuditExportMenu
              menuDisabled={!!sheetExport.printStage || items.length === 0}
              exportDisabled={ledger.exportItems.length === 0}
              onPrint={() => void sheetExport.handlePrint()}
              onDownloadPdf={() => void sheetExport.handleDownloadPdf()}
              onExport={(format) => void sheetExport.handleExport(format)}
              onStartOver={isReadOnlyTab ? undefined : () => setShowResetDialog(true)}
            />
          )}
          <AuditCloudPill
            session={cloud.session}
            isReadOnly={cloud.isReadOnly}
            lastSyncedAt={cloud.lastSyncedAt}
          />
        </div>
      </div>

      <div
        ref={scrollAreaRef}
        className="flex-1 overflow-y-auto p-4 md:p-8 md:pt-4 flex justify-center"
        style={{
          paddingBottom:
            "calc(var(--kb-inset, 0px) + var(--tauri-bottom, env(safe-area-inset-bottom, 0px)) + 1rem)",
        }}
      >
        <div className={STEP_WIDTH(step)}>
          {step === "ledger" && (
            <>
              <AuditCloudInspectionBanner
                session={cloud.session}
                isReadOnly={cloud.isReadOnly}
                conflictMessage={cloud.conflictMessage}
                draftResolution={cloud.draftResolution}
                isTakeoverOpen={cloud.isTakeoverOpen}
                onTakeoverOpenChange={cloud.setIsTakeoverOpen}
                onTakeoverConfirm={() => void cloud.takeover()}
                isTakingOver={cloud.isTakingOver}
                onDiscardAbandonedDraft={cloud.discardAbandonedDraft}
                onRestartAbandonedDraft={() => void cloud.restartAbandonedAsNewSession()}
              />
              <AuditLedgerStep
                items={ledger.visibleItems}
                allItems={items}
                rawProducts={rawProducts}
                totalItems={items.length}
                isLoading={isLoading}
                presync={presync}
                syncSummary={syncSummary}
                onDismissSyncSummary={dismissSyncSummary}
                isReadOnly={isReadOnly}
                onUpdateItem={updateLedgerItem}
                onCountRow={(id, qty) => {
                  recordCountDuringSync(id);
                  void countRow(id, qty);
                }}
                onClearCount={cancelPendingCounts}
                categories={ledger.categories}
                selectedCategory={ledger.selectedCategory}
                setSelectedCategory={ledger.setSelectedCategory}
                locations={ledger.locations}
                selectedLocation={ledger.selectedLocation}
                setSelectedLocation={ledger.setSelectedLocation}
                countStatus={ledger.countStatus}
                setCountStatus={ledger.setCountStatus}
                countedCount={countedItems.length}
                search={ledger.search}
                setSearch={ledger.setSearch}
                scrollElementRef={scrollAreaRef}
                sort={ledger.sort}
              />
            </>
          )}

          {step === "review" && (
            <AuditReviewStep
              countedItems={countedItems}
              adjustedItems={adjustedItems}
              freshness={freshness}
              staleAcknowledged={staleAcknowledged}
              onStaleAcknowledgedChange={setStaleAcknowledged}
            />
          )}

          {step === "done" && (
            <div className="text-center py-10 animate-in zoom-in-95 duration-500">
              <div className="w-16 h-16 rounded-full bg-emerald-500/10 text-emerald-700 flex items-center justify-center mx-auto mb-4">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <div className="text-[18px] font-semibold mb-1.5">Audit submitted</div>
              <div className="text-[13px] text-muted-foreground mb-6">
                {submittedSummary?.counted ?? countedItems.length} items counted ·{" "}
                {submittedSummary?.adjusted ?? adjustedItems.length} adjusted
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="border-t border-border bg-background p-4 md:px-8 md:py-5 flex justify-center shrink-0">
        <div className={STEP_WIDTH(step)}>
          {step === "ledger" && (
            <>
              <AuditSyncConflictSummary conflicts={syncConflicts} />
              <button className={`${PRIMARY_BUTTON} disabled:opacity-60`} disabled={isBlockedBySync(presync) || syncConflicts.length > 0} onClick={() => setStep("review")}>
                Review &amp; submit
              </button>
            </>
          )}
          {step === "review" && (
            <button
              className={`${PRIMARY_BUTTON} disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-2`}
              disabled={isSubmitting || isReadOnly || countedItems.length === 0 || syncConflicts.length > 0 || (freshness.shouldWarn && !staleAcknowledged)}
              onClick={submitAudit}
            >
              {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
              {isSubmitting ? "Submitting..." : isReadOnly ? "Read Only Mode" : "Submit audit"}
            </button>
          )}
          {step === "done" && (
            <button className={PRIMARY_BUTTON} onClick={onClose}>Close Audit</button>
          )}
        </div>
      </div>
    </div>
  );
}

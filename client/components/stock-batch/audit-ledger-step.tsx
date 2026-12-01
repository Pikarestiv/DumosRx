import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { SearchX } from "lucide-react";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { EmptyState } from "@/components/ui/empty-state";
import { CameraScannerDialog } from "@/components/pos/camera-scanner-dialog";
import type { ProductWithDetails } from "@/lib/types/product";
import type { AuditItem } from "./stock-audits";
import {
  ALL_AUDIT_CATEGORIES,
  ALL_AUDIT_LOCATIONS,
  type AuditCountStatus,
  type AuditSortKey,
} from "./audit-derivations";
import { AuditMobileCard } from "./audit-mobile-card";
import {
  AuditDesktopTable,
  AuditMobileSortBar,
  AuditMobileTotalsBar,
} from "./audit-ledger-views";
import { AuditLedgerToolbar } from "./audit-ledger-toolbar";
import { useMediaQuery } from "@/hooks/use-media-query";
import type { SortDirection } from "@/lib/hooks/use-sortable-data";
import type { PreAuditSync } from "@/lib/hooks/use-pre-audit-sync";
import { AuditPresyncPanel } from "./audit-presync-panel";
import type { AuditSyncSummary } from "./audit-sync-diff";
import { AuditPriceModals } from "./audit-price-modals";
import { useAuditScanJump } from "./use-audit-scan-jump";

const LEDGER_ROW_HEIGHT = 54;

const LEDGER_COLUMNS: { label: string; key: AuditSortKey }[] = [
  { label: "Counted Qty", key: "countedQty" },
  { label: "System Qty", key: "systemQty" },
  { label: "Diff Qty", key: "diffQty" },
  { label: "Avg. Cost Price", key: "costPrice" },
  { label: "Selling Price", key: "sellingPrice" },
  { label: "Last Counted", key: "lastAuditedAt" },
];

interface AuditLedgerStepProps {
  items: AuditItem[];
  allItems?: AuditItem[];
  rawProducts?: ProductWithDetails[];
  totalItems: number;
  isLoading: boolean;
  presync: PreAuditSync;
  syncSummary?: AuditSyncSummary | null;
  onDismissSyncSummary?: () => void;
  isReadOnly?: boolean;
  onUpdateItem: (id: string, patch: Partial<AuditItem>) => void;
  onCountRow: (id: string, countedQty?: number) => void;
  onClearCount: (id: string) => void;
  categories: { id: string; label: string; count: number }[];
  selectedCategory: string;
  setSelectedCategory: (category: string) => void;
  locations?: { id: string; label: string; count: number }[];
  selectedLocation?: string;
  setSelectedLocation?: (location: string) => void;
  countStatus: AuditCountStatus;
  setCountStatus: (status: AuditCountStatus) => void;
  countedCount: number;
  search: string;
  setSearch: (val: string) => void;
  scrollElementRef: React.RefObject<HTMLDivElement | null>;
  sort: {
    sortKey: AuditSortKey | null;
    direction: SortDirection;
    toggleSort: (key: AuditSortKey) => void;
  };
}

export function AuditLedgerStep({
  items,
  allItems,
  rawProducts = [],
  totalItems,
  isLoading,
  presync,
  syncSummary = null,
  onDismissSyncSummary,
  isReadOnly = false,
  onUpdateItem,
  onCountRow,
  onClearCount,
  categories,
  selectedCategory,
  setSelectedCategory,
  locations = [],
  selectedLocation = ALL_AUDIT_LOCATIONS,
  setSelectedLocation,
  countStatus,
  setCountStatus,
  countedCount,
  search,
  setSearch,
  scrollElementRef,
  sort,
}: AuditLedgerStepProps) {
  const canViewCost = useHasPermission("view_cost_fields");
  const canEditProductCost = useHasPermission("edit_product_cost");
  const canEditProductPrice = useHasPermission("edit_product_price");
  const isDesktop = useMediaQuery("(min-width: 1024px)");

  const [blindCount, setBlindCount] = useState(false);
  const [costModalProductId, setCostModalProductId] = useState<string | null>(null);
  const [sellingModalProductId, setSellingModalProductId] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const editingLocked = isReadOnly || presync.state === "failed";

  const displayedColumns = useMemo(
    () =>
      LEDGER_COLUMNS.filter((c) => {
        if (!canViewCost && c.key === "costPrice") return false;
        if (blindCount && (c.key === "systemQty" || c.key === "diffQty")) return false;
        return true;
      }),
    [canViewCost, blindCount],
  );

  const totals = useMemo(
    () =>
      items.reduce(
        (acc, item) => {
          const countedQty = item.countedQty ?? item.systemQty;
          const diffQty = countedQty - item.systemQty;
          acc.diffQty += diffQty;
          acc.diffCost +=
            item.costPrice !== undefined ? diffQty * item.costPrice : 0;
          acc.diffSelling +=
            item.sellingPrice !== undefined ? diffQty * item.sellingPrice : 0;
          return acc;
        },
        { diffQty: 0, diffCost: 0, diffSelling: 0 },
      ),
    [items],
  );

  const { sortKey, direction, toggleSort } = sort;
  const hasActiveFilters =
    selectedCategory !== ALL_AUDIT_CATEGORIES ||
    selectedLocation !== ALL_AUDIT_LOCATIONS ||
    countStatus !== "all" ||
    search.trim().length > 0;
  const clearFilters = () => {
    setSelectedCategory(ALL_AUDIT_CATEGORIES);
    setSelectedLocation?.(ALL_AUDIT_LOCATIONS);
    setCountStatus("all");
    setSearch("");
  };

  const rowsContainerRef = useRef<HTMLDivElement>(null);
  const [scrollMargin, setScrollMargin] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const top = rowsContainerRef.current?.offsetTop;
    if (top !== undefined && top !== scrollMargin) setScrollMargin(top);
  });

  const rowVirtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollElementRef.current,
    estimateSize: () => (isDesktop ? LEDGER_ROW_HEIGHT : 204),
    overscan: 10,
    scrollMargin,
  });

  const scanJump = useAuditScanJump({
    allItems: allItems ?? items,
    visibleItems: items,
    searchInputRef,
    rowVirtualizer,
    hasActiveFilters,
    onClearFilters: clearFilters,
    disabled: editingLocked || Boolean(costModalProductId || sellingModalProductId),
  });

  const toggleBlindCount = () => {
    const next = !blindCount;
    setBlindCount(next);
    if (next && countStatus === "differences") setCountStatus("all");
  };

  return (
    <div className="animate-in fade-in slide-in-from-bottom-4 duration-300 pb-4">
      <div className="text-[17px] font-semibold mb-1.5">Physical inventory</div>
      <div className="text-[13px] text-muted-foreground mb-4">
        Counted Qty starts empty: type or step what you counted, scan a barcode to jump to its row, or tick a row that matched.{" "}
        {`(${items.length} of ${totalItems} item${totalItems === 1 ? "" : "s"} shown, ${countedCount} counted)`}
      </div>

      <AuditLedgerToolbar
        categories={categories}
        selectedCategory={selectedCategory}
        setSelectedCategory={setSelectedCategory}
        locations={locations}
        selectedLocation={selectedLocation}
        setSelectedLocation={setSelectedLocation}
        countStatus={countStatus}
        setCountStatus={setCountStatus}
        blindCount={blindCount}
        onToggleBlindCount={toggleBlindCount}
        search={search}
        setSearch={setSearch}
        searchInputRef={searchInputRef}
        onScanCode={scanJump.handleScanCode}
        onOpenCameraScanner={() => scanJump.setScannerOpen(true)}
        editingLocked={editingLocked}
      />

      <AuditPresyncPanel
        presync={presync}
        isReadOnly={isReadOnly}
        syncSummary={syncSummary}
        onDismissSyncSummary={onDismissSyncSummary}
      />

      {isLoading && items.length === 0 && (
        <div className="text-center p-8 text-muted-foreground">Loading items...</div>
      )}

      {(!isLoading || items.length > 0) && !isDesktop && (
        <div>
          {items.length > 0 && (
            <AuditMobileSortBar
              columns={displayedColumns}
              sortKey={sortKey}
              direction={direction}
              onToggleSort={toggleSort}
            />
          )}

          {items.length === 0 ? (
            <EmptyState
              icon={SearchX}
              title="No items match"
              description="Try a different search term, location, or category."
              action={hasActiveFilters ? { label: "Clear filters", onClick: clearFilters } : undefined}
            />
          ) : (
            <>
              <div
                ref={rowsContainerRef}
                className="relative"
                style={{ height: items.length > 0 ? rowVirtualizer.getTotalSize() : undefined }}
              >
                {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                  const item = items[virtualRow.index];
                  if (!item) return null;
                  return (
                    <div
                      key={item.id}
                      data-index={virtualRow.index}
                      ref={rowVirtualizer.measureElement}
                      className="absolute top-0 left-0 w-full pb-2.5"
                      style={{ transform: `translateY(${virtualRow.start - scrollMargin}px)` }}
                    >
                      <AuditMobileCard
                        item={item}
                        canEditProductCost={canEditProductCost}
                        canEditProductPrice={canEditProductPrice}
                        canViewCost={canViewCost}
                        blindCount={blindCount}
                        highlighted={scanJump.highlightedItemId === item.id}
                        isReadOnly={editingLocked}
                        onUpdateItem={onUpdateItem}
                        onCountRow={onCountRow}
                        onClearCount={onClearCount}
                        onEditCostPrice={setCostModalProductId}
                        onEditSellingPrice={setSellingModalProductId}
                      />
                    </div>
                  );
                })}
              </div>

              {!blindCount && (
                <AuditMobileTotalsBar
                  diffQty={totals.diffQty}
                  diffCost={totals.diffCost}
                  diffSelling={totals.diffSelling}
                  canViewCost={canViewCost}
                />
              )}
            </>
          )}
        </div>
      )}

      {(!isLoading || items.length > 0) && isDesktop && (
        <AuditDesktopTable
          items={items}
          displayedColumns={displayedColumns}
          canViewCost={canViewCost}
          canEditProductCost={canEditProductCost}
          canEditProductPrice={canEditProductPrice}
          blindCount={blindCount}
          highlightedItemId={scanJump.highlightedItemId}
          isReadOnly={editingLocked}
          sortKey={sortKey}
          direction={direction}
          toggleSort={toggleSort}
          totals={totals}
          selectedCategory={selectedCategory}
          selectedLocation={selectedLocation}
          countStatus={countStatus}
          search={search}
          hasActiveFilters={hasActiveFilters}
          onClearFilters={clearFilters}
          onUpdateItem={onUpdateItem}
          onCountRow={onCountRow}
          onClearCount={onClearCount}
          onEditCostPrice={setCostModalProductId}
          onEditSellingPrice={setSellingModalProductId}
          rowsContainerRef={rowsContainerRef}
          rowVirtualizer={rowVirtualizer}
          scrollMargin={scrollMargin}
        />
      )}

      {scanJump.scannerOpen && (
        <CameraScannerDialog
          isOpen={scanJump.scannerOpen}
          onClose={() => scanJump.setScannerOpen(false)}
          onScanSuccess={(code) => { scanJump.handleScanCode(code); }}
        />
      )}

      {(costModalProductId || sellingModalProductId) && (
        <AuditPriceModals
          costProductId={costModalProductId}
          onCloseCostModal={() => setCostModalProductId(null)}
          sellingProductId={sellingModalProductId}
          onCloseSellingModal={() => setSellingModalProductId(null)}
          onSwitchCostToSelling={(id) => { setCostModalProductId(null); setSellingModalProductId(id); }}
          rawProducts={rawProducts}
          items={allItems ?? items}
          canViewCost={canViewCost}
          canEditCost={canEditProductCost}
        />
      )}
    </div>
  );
}

"use client";

import { useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Card } from "@/components/ui/card";
import { TrendingUp } from "lucide-react";
import { formatReportMoney } from "@/lib/utils/report-cell-format";
import { UNKNOWN_PROFIT_LABEL } from "@/lib/utils/sale-line-profit";
import { SortableHeaderCell } from "@/components/ui/sortable-header-cell";
import { useSortableData } from "@/lib/hooks/use-sortable-data";
import { useStore } from "@/lib/context/store-context";
import { EmptyState } from "@/components/ui/empty-state";
import { ScrollToTopButton } from "@/components/ui/scroll-to-top-button";
import { ProductName } from "@/components/ui/product-name";
import { useMediaQuery } from "@/hooks/use-media-query";
import {
  ProductPerformanceMobileList,
  type ProductPerformanceSortKey,
} from "./product-performance-mobile-list";

export interface ProductPerformanceRow {
  id: string;
  name: string;
  category: string;
  revenue: number;
  units: number;
  cost: number;
  margin: number | null;
}

interface ProductPerformanceTableProps {
  products: ProductPerformanceRow[];
}

/** Uniform single-line rows, so a fixed estimate is exact; each row still
 * measures itself in case a wrapped cell ever makes one taller. */
const ROW_HEIGHT = 41;

// Full, sortable product performance breakdown for the selected time range - replaces the old top-5-only "Top Selling Prod…
// Rationale: docs/CLIENT_COMMENTS.md#block-components-analytics-product-performance-table-tsx-L35
export function ProductPerformanceTable({ products }: ProductPerformanceTableProps) {
  const { storeProfile } = useStore();
  const currencyCode = storeProfile?.currency;
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const scrollRef = useRef<HTMLDivElement>(null);
  const { sortKey, direction, toggleSort, sortedData } = useSortableData<
    ProductPerformanceRow,
    ProductPerformanceSortKey
  >(products, {
    name: (p) => p.name.toLowerCase(),
    category: (p) => p.category.toLowerCase(),
    revenue: (p) => p.revenue,
    units: (p) => p.units,
    margin: (p) => p.margin ?? Number.NEGATIVE_INFINITY,
  });

  const rowVirtualizer = useVirtualizer({
    count: sortedData.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 10,
  });

  return (
    <Card className="p-4 sm:p-5 border shadow-sm rounded-2xl lg:col-span-2">
      <div className="mb-4">
        <div className="text-[14.5px] font-semibold">Product Performance</div>
        <div className="text-[12px] text-muted-foreground">
          {isDesktop
            ? "Every product sold this period - click a column to sort"
            : "Every product sold this period"}
        </div>
      </div>

      {sortedData.length === 0 ? (
        <EmptyState icon={TrendingUp} title="No sales data" description="No sales data available for the selected filters." />
      ) : !isDesktop ? (
        <ProductPerformanceMobileList
          products={sortedData}
          currencyCode={currencyCode}
          sortKey={sortKey}
          direction={direction}
          onToggleSort={toggleSort}
        />
      ) : (
        <div className="overflow-x-auto">
          <div role="table" aria-label="Product performance" className="w-full min-w-[560px]">
            <div role="rowgroup">
              <div
                role="row"
                className="grid grid-cols-[1.6fr_1fr_90px_90px_90px] gap-2 px-3 py-2 text-[11px] font-bold text-muted-foreground uppercase tracking-wide border-b border-border"
              >
                <SortableHeaderCell
                  label="Product"
                  active={sortKey === "name"}
                  direction={direction}
                  onClick={() => toggleSort("name")}
                />
                <SortableHeaderCell
                  label="Category"
                  active={sortKey === "category"}
                  direction={direction}
                  onClick={() => toggleSort("category")}
                />
                <SortableHeaderCell
                  label="Revenue"
                  active={sortKey === "revenue"}
                  direction={direction}
                  onClick={() => toggleSort("revenue")}
                  className="justify-end"
                />
                <SortableHeaderCell
                  label="Units"
                  active={sortKey === "units"}
                  direction={direction}
                  onClick={() => toggleSort("units")}
                  className="justify-end"
                />
                <SortableHeaderCell
                  label="Margin"
                  active={sortKey === "margin"}
                  direction={direction}
                  onClick={() => toggleSort("margin")}
                  className="justify-end"
                />
              </div>
            </div>
            {/* Virtualized: this table deliberately lists EVERY product sold in the period (see the doc comment on getBIMetrics's produ… — docs/CLIENT_COMMENTS.md#block-components-analytics-product-performance-table-tsx-L114 */}
            <div
              ref={scrollRef}
              role="rowgroup"
              className="max-h-[420px] overflow-y-auto"
            >
              <div
                className="relative w-full"
                style={{ height: rowVirtualizer.getTotalSize() }}
              >
              {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                const p = sortedData[virtualRow.index];
                return (
                <div
                  key={p.id}
                  data-index={virtualRow.index}
                  ref={rowVirtualizer.measureElement}
                  role="row"
                  className="absolute top-0 left-0 w-full grid grid-cols-[1.6fr_1fr_90px_90px_90px] gap-2 px-3 py-2.5 items-center text-[13px] border-b border-border/50"
                  style={{ transform: `translateY(${virtualRow.start}px)` }}
                >
                  <div role="cell" className="min-w-0">
                    <ProductName name={p.name} className="font-medium" />
                  </div>
                  <div role="cell" className="text-muted-foreground truncate">
                    {p.category}
                  </div>
                  <div role="cell" className="text-right font-semibold">
                    {formatReportMoney(p.revenue, currencyCode)}
                  </div>
                  <div role="cell" className="text-right text-muted-foreground">
                    {p.units}
                  </div>
                  <div
                    role="cell"
                    className={`text-right font-semibold ${p.margin == null ? "text-muted-foreground" : p.margin >= 0 ? "text-emerald-600" : "text-destructive"}`}
                  >
                    {p.margin == null ? UNKNOWN_PROFIT_LABEL : `${p.margin.toFixed(0)}%`}
                  </div>
                </div>
                );
              })}
              </div>
            </div>
            <ScrollToTopButton scrollRef={scrollRef} />
          </div>
        </div>
      )}
    </Card>
  );
}

"use client";

import { useMemo } from "react";
import { FileText } from "lucide-react";

import { EmptyState } from "@/components/ui/empty-state";
import { SortableHeaderCell } from "@/components/ui/sortable-header-cell";
import { useSortableData } from "@/lib/hooks/use-sortable-data";
import { cn } from "@/lib/utils";
import { useMediaQuery } from "@/hooks/use-media-query";
import { ReportMobileCardList } from "./report-mobile-card-list";

export type ReportRow = Record<string, unknown>;

interface ReportTableViewProps {
  rows: ReportRow[];
  /** Column order, from the report's own config, so the view matches the
   * CSV/PDF. Falls back to the first row's key order. */
  headers?: string[];
  /** Given only for a report whose rows open a record of their own; without
   * it rows stay plain text and are neither focusable nor hoverable. */
  onRowClick?: (row: ReportRow) => void;
  emptyTitle?: string;
  emptyDescription?: string;
  formatCell?: (column: string, value: unknown) => string;
  rightAligned?: string[];
  wideColumns?: string[];
  mediumColumns?: string[];
  totals?: Record<string, string>;
}

function cellText(value: unknown): string {
  if (value == null) return "";
  return String(value);
}

/** Numbers must sort numerically even though every report row is typed as
 * `unknown`: "1,000" ordering before "9" is the classic string-sort bug. */
function comparableValue(value: unknown): string | number {
  if (typeof value === "number") return value;
  const text = cellText(value).trim();
  if (text === "") return "";
  const numeric = Number(text.replace(/[^0-9.-]/g, ""));
  return text !== "" && Number.isFinite(numeric) && /\d/.test(text) && !/[a-zA-Z]/.test(text)
    ? numeric
    : text.toLowerCase();
}

// One generic on-screen renderer for every Report Center report:
// Rationale: docs/CLIENT_COMMENTS.md#block-components-reports-report-table-view-tsx-L40
export function ReportTableView({
  rows,
  headers,
  onRowClick,
  emptyTitle,
  emptyDescription,
  formatCell = (_column, value) => cellText(value),
  rightAligned = [],
  wideColumns = [],
  mediumColumns = [],
  totals,
}: ReportTableViewProps) {
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const columns = useMemo(
    () => headers ?? (rows.length > 0 ? Object.keys(rows[0]) : []),
    [headers, rows],
  );

  const accessors = useMemo(() => {
    const map: Record<string, (row: ReportRow) => string | number> = {};
    for (const column of columns) {
      map[column] = (row) => comparableValue(row[column]);
    }
    return map;
  }, [columns]);

  const { sortKey, direction, toggleSort, sortedData } = useSortableData(
    rows,
    accessors,
  );

  if (rows.length === 0 || columns.length === 0) {
    return (
      <EmptyState
        icon={FileText}
        title={emptyTitle ?? "Nothing to show"}
        description={emptyDescription ?? "No rows matched the selected date range and filters."}
      />
    );
  }

  if (!isDesktop) {
    return (
      <ReportMobileCardList
        rows={sortedData}
        columns={columns}
        sortKey={sortKey}
        direction={direction}
        onSelectSort={(column) => toggleSort(column)}
        onToggleDirection={() => sortKey && toggleSort(sortKey)}
        onRowClick={onRowClick}
        formatCell={formatCell}
        totals={totals}
      />
    );
  }

  const gridTemplate = columns
    .map((column) =>
      wideColumns.includes(column) ? "minmax(220px, 2fr)" : mediumColumns.includes(column) ? "minmax(150px, 1fr)" : "minmax(110px, 1fr)",
    )
    .join(" ");
  const alignFor = (column: string) => (rightAligned.includes(column) ? "text-right justify-end" : "");
  const hasTotals = totals && Object.keys(totals).length > 0;

  return (
    <div className="border border-border rounded-xl overflow-x-auto">
      <div role="table" aria-label="Report rows" className="w-full text-[12.5px]">
        <div role="rowgroup">
          <div
            role="row"
            className="grid bg-muted/40 text-muted-foreground text-[11px] uppercase font-semibold"
            style={{ gridTemplateColumns: gridTemplate }}
          >
            {columns.map((column) => (
              <div key={column} role="columnheader" className={cn("px-3 py-2 flex whitespace-nowrap", alignFor(column))}>
                <SortableHeaderCell
                  label={column}
                  active={sortKey === column}
                  direction={direction}
                  onClick={() => toggleSort(column)}
                  className="whitespace-nowrap"
                />
              </div>
            ))}
          </div>
        </div>
        <div role="rowgroup" className="divide-y divide-border">
          {sortedData.map((row, index) => (
            <div
              key={index}
              role="row"
              tabIndex={onRowClick ? 0 : undefined}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              onKeyDown={
                onRowClick
                  ? (event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        onRowClick(row);
                      }
                    }
                  : undefined
              }
              className={cn(
                "grid transition-colors",
                onRowClick
                  ? "cursor-pointer hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                  : "hover:bg-muted/30",
              )}
              style={{ gridTemplateColumns: gridTemplate }}
            >
              {columns.map((column) => (
                <div
                  key={column}
                  role="cell"
                  className={cn(
                    "px-3 py-2",
                    !wideColumns.includes(column) && "truncate",
                    rightAligned.includes(column) && "text-right tabular-nums",
                  )}
                  title={cellText(row[column])}
                >
                  {wideColumns.includes(column) ? (
                    <div className="line-clamp-2 overflow-hidden">{formatCell(column, row[column])}</div>
                  ) : (
                    formatCell(column, row[column])
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>
        {hasTotals && (
          <div role="rowgroup">
            <div
              role="row"
              className="grid border-t border-border bg-muted/40 font-semibold"
              style={{ gridTemplateColumns: gridTemplate }}
            >
              {columns.map((column, index) => (
                <div
                  key={column}
                  role="cell"
                  className={cn("px-3 py-2 truncate", rightAligned.includes(column) && "text-right tabular-nums")}
                >
                  {index === 0 ? `Total · ${rows.length} row${rows.length === 1 ? "" : "s"}` : totals[column] ?? ""}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

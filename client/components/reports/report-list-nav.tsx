"use client";

import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { SearchInput } from "@/components/ui/search-input";
import { cn } from "@/lib/utils";
import { formatDateSafe } from "@/lib/utils/date-utils";
import type { ReportCatalogGroup } from "@/lib/constants/report-catalog";
import type { ReportId } from "@/lib/hooks/use-report-export";

interface ReportListNavProps {
  catalog: ReportCatalogGroup[];
  selectedId?: ReportId;
  recentReports: { id: ReportId; title: string; generatedAt: string }[];
  onSelect: (id: ReportId) => void;
}

export function ReportListNav({ catalog, selectedId, recentReports, onSelect }: ReportListNavProps) {
  const [search, setSearch] = useState("");
  const needle = search.trim().toLowerCase();
  const groups = catalog
    .map((group) => ({
      ...group,
      reports: needle
        ? group.reports.filter((r) =>
            `${group.area} ${r.title} ${r.description}`.toLowerCase().includes(needle),
          )
        : group.reports,
    }))
    .filter((group) => group.reports.length > 0);

  return (
    <nav aria-label="Reports" className="space-y-4">
      <SearchInput
        value={search}
        onChange={setSearch}
        placeholder="Find a report: sales, stock, expenses..."
        aria-label="Find a report"
      />

      {recentReports.length > 0 && !needle && (
        <div className="space-y-1.5">
          <p className="text-[12px] text-muted-foreground">Recent · opens with fresh data</p>
          <div className="flex flex-wrap gap-1.5">
            {recentReports.map((recent) => (
              <button
                key={recent.id}
                type="button"
                onClick={() => onSelect(recent.id)}
                className="rounded-full border border-slate-200 dark:border-slate-800 px-3 py-1 text-[12px] hover:bg-muted transition-colors"
                title={`Last exported ${formatDateSafe(recent.generatedAt, "dd/MM/yyyy HH:mm")}`}
              >
                {recent.title}
              </button>
            ))}
          </div>
        </div>
      )}

      {groups.length === 0 && (
        <p className="text-[13px] text-muted-foreground py-4">
          No report matches &ldquo;{search}&rdquo;. Try a word like sales, stock or expenses.
        </p>
      )}

      {groups.map((group) => (
        <div key={group.area}>
          <h3 className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            {group.area}
          </h3>
          <ul className="space-y-0.5">
            {group.reports.map((report) => {
              const active = report.id === selectedId;
              return (
                <li key={report.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(report.id)}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "w-full flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-[13.5px] transition-colors",
                      active
                        ? "bg-primary/10 text-primary font-semibold"
                        : "hover:bg-muted text-foreground",
                    )}
                  >
                    {report.title}
                    <ChevronRight className="h-4 w-4 text-muted-foreground lg:hidden" />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

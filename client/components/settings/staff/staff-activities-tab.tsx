"use client";

import { History, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { SearchInput } from "@/components/ui/search-input";
import { FilterPill } from "@/components/ui/filter-pill";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { SETTINGS_CARD_SURFACE } from "@/components/settings/shared/settings-card";
import { describeActivity } from "@/components/activity-log/describe-activity";
import { ACTIVITY_KINDS, activityKind, type ActivityKind } from "@/lib/activity-kinds";
import { useStore } from "@/lib/context/store-context";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { lastSevenDays, useStaffActivityLog } from "@/lib/hooks/use-staff-activity-log";
import { formatDateSafe } from "@/lib/utils/date-utils";
import { cn } from "@/lib/utils";
import type { AuditLogRow } from "@/lib/types/audit-log";
import { groupActivityByDay } from "./activity-day-groups";

const KIND_BY_VALUE = new Map(ACTIVITY_KINDS.map((k) => [k.value, k]));

function ActivityRow({ row, branchName }: { row: AuditLogRow; branchName?: string }) {
  const kind = KIND_BY_VALUE.get(activityKind(row));
  const what = describeActivity(row);
  const repeats = (row.occurrence_count ?? 1) > 1 ? ` (×${row.occurrence_count})` : "";
  return (
    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 border-b border-slate-100 px-4 py-3 text-sm last:border-b-0 dark:border-slate-800">
      <time dateTime={row.created_at} title={formatDateSafe(row.created_at, "dd/MM/yyyy HH:mm", "")} className="w-20 shrink-0 whitespace-nowrap tabular-nums text-muted-foreground">
        {formatDateSafe(row.created_at, "HH:mm", "--:--")}
      </time>
      <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium", kind?.chipClass)}>{kind?.label}</span>
      <span className="min-w-0 flex-1 basis-64">
        <span className="font-semibold">{row.user_name || "System"}</span>{" "}
        {what.charAt(0).toLowerCase() + what.slice(1)}
        {repeats}
      </span>
      {branchName && <span className="text-xs text-muted-foreground">{branchName}</span>}
    </div>
  );
}

export function StaffActivitiesTab() {
  const canViewAll = useHasPermission("view_activity_log");
  const { storeProfile } = useStore();
  const log = useStaffActivityLog({ restrictToStaff: !canViewAll });
  const groups = groupActivityByDay(log.rows, new Date());
  const isFiltered = log.search.trim() !== "" || log.kind !== "all" || log.userId !== "all";

  const clearFilters = () => {
    log.setSearch("");
    log.setKind("all");
    log.setUserId("all");
    log.setDateRange(lastSevenDays());
  };

  return (
    <section className={cn(SETTINGS_CARD_SURFACE, "overflow-hidden")}>
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-4 dark:border-slate-800">
        <div className="flex min-w-0 flex-1 basis-64">
          <SearchInput value={log.search} onChange={log.setSearch} placeholder="Search activity" aria-label="Search activity" />
        </div>
        <DateRangePicker value={log.dateRange} onChange={log.setDateRange} />
        <FilterPill
          label="Person"
          value={log.userId}
          onValueChange={log.setUserId}
          options={[{ value: "all", label: "Everyone" }, ...log.people.map((p) => ({ value: p.user_id, label: p.user_name || "Unknown" }))]}
        />
        {canViewAll && (
          <FilterPill
            label="Action"
            value={log.kind}
            onValueChange={(v) => log.setKind(v as ActivityKind | "all")}
            options={[{ value: "all", label: "All actions" }, ...ACTIVITY_KINDS.map((k) => ({ value: k.value, label: k.label }))]}
          />
        )}
      </div>

      {log.isLoading && (
        <div className="flex h-24 items-center justify-center">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      )}
      {!log.isLoading && log.rows.length === 0 && (
        <EmptyState
          icon={History}
          title="No activity found"
          description="Nothing matches these filters. Try a longer date range."
          action={isFiltered ? { label: "Clear filters", onClick: clearFilters } : undefined}
        />
      )}
      {!log.isLoading &&
        groups.map((group) => (
          <div key={group.key}>
            <div className="border-b border-slate-100 bg-slate-50 px-4 py-2 text-xs font-semibold tracking-wide text-muted-foreground dark:border-slate-800 dark:bg-slate-950/40">
              {group.label}
            </div>
            {group.rows.map((row) => (
              <ActivityRow key={row.id} row={row} branchName={storeProfile?.name} />
            ))}
          </div>
        ))}

      {log.total > 0 && (
        <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-sm text-muted-foreground dark:border-slate-800">
          <span>
            Showing 1–{log.rows.length} of {log.total}
          </span>
          {log.hasMore && (
            <Button variant="outline" onClick={log.loadMore}>
              Load more
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

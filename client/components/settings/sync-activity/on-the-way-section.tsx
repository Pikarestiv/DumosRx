"use client";

import { useState } from "react";
import { Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SettingsCard } from "@/components/settings/shared/settings-card";
import { formatDateSafe } from "@/lib/utils/date-utils";
import { actionPhrase, describeChange } from "@/lib/utils/sync-activity-labels";
import type { SyncActivityLists } from "@/lib/hooks/use-sync-activity";
import { ChangeText, ChangeTile, OnTheWayRow } from "./on-the-way-row";

function typeTitle(table: string, operation: string, count: number): string {
  if (table === "sales") return `${count} sale${count === 1 ? "" : "s"}`;
  const phrase = actionPhrase(table, operation, count);
  return `${count} ${phrase}`;
}

export function OnTheWaySection({
  lists,
  total,
  now,
  formatMoney,
}: {
  lists: SyncActivityLists;
  total: number;
  now: number;
  formatMoney: (n: number) => string;
}) {
  const [showSynced, setShowSynced] = useState(false);
  if (total === 0 && lists.justSynced.length === 0) return null;

  return (
    <SettingsCard
      title="On the way"
      description="These send by themselves. Nothing for you to do."
      action={total > 0 ? <span className="text-sm font-semibold">{total} change{total === 1 ? "" : "s"}</span> : undefined}
    >
      {lists.openType && (
        <div className="px-3 py-1 sm:px-4">
          <Button variant="ghost" className="min-h-11" onClick={() => lists.setOpenType(null)}>
            <ChevronLeft aria-hidden className="mr-1 h-4 w-4" />
            All changes
          </Button>
        </div>
      )}
      {lists.typeGroups && (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {lists.typeGroups.map((group) => (
            <li key={`${group.table_name}:${group.operation}`}>
              <button
                type="button"
                className="flex min-h-11 w-full items-center gap-4 px-5 py-3 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-6"
                onClick={() => lists.setOpenType(group.table_name)}
              >
                <ChangeTile icon={describeChange({ ...group, record_id: "", record_name: null, amount: null, item_count: null, quantity: null, movement_type: null, staff_name: null }, formatMoney).icon} />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">
                    {typeTitle(group.table_name, group.operation, group.count)}
                    {group.amount != null && ` · ${formatMoney(Number(group.amount))}`}
                  </span>
                  <span className="block text-sm text-muted-foreground">
                    Oldest from {formatDateSafe(group.oldest, "dd/MM/yyyy HH:mm", "unknown")}
                  </span>
                </span>
                <ChevronRight aria-hidden className="h-4 w-4 text-muted-foreground" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {!lists.typeGroups && lists.rows.length > 0 && (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {lists.rows.map((row) => (
            <OnTheWayRow key={row.id} row={row} now={now} formatMoney={formatMoney} onRetry={(r) => void lists.retry(r)} />
          ))}
        </ul>
      )}
      {lists.justSynced.length > 0 && (
        <div>
          <button
            type="button"
            aria-expanded={showSynced}
            onClick={() => setShowSynced((open) => !open)}
            className="flex min-h-11 w-full items-center gap-3 px-5 py-3 text-left font-medium hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-6"
          >
            <Check aria-hidden className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <span className="flex-1">
              Just synced <span className="font-normal text-muted-foreground">({lists.justSynced.length})</span>
            </span>
            {showSynced ? <ChevronUp aria-hidden className="h-4 w-4" /> : <ChevronDown aria-hidden className="h-4 w-4" />}
          </button>
          {showSynced && (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {lists.justSynced.map((row) => (
                <li key={`${row.table_name}:${row.record_id}:${row.delivered_at}`} className="flex items-center gap-4 px-5 py-3 sm:px-6">
                  <ChangeTile icon={describeChange(row, formatMoney).icon} />
                  <ChangeText row={{ ...row, created_at: new Date(row.delivered_at).toISOString() }} now={now} formatMoney={formatMoney} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </SettingsCard>
  );
}

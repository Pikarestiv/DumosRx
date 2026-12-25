"use client";

import { useState } from "react";
import { refusalGroupLine, refusalsSummary } from "@/lib/admin/sync-history";
import { syncReasonName } from "@/lib/admin/sync-reasons";
import type { AdminStoreSyncHealth } from "@/lib/types/admin-platform";
import { SectionCard } from "./store-page-primitives";
import { SyncRefusalsDialog } from "./sync-refusals-dialog";

interface RefusalsCardProps {
  storeId: string;
  data?: AdminStoreSyncHealth;
  isError: boolean;
  stuckChanges: number;
  now?: Date;
}

const MESSAGE = "px-5 py-5 text-slate-600 sm:px-6 dark:text-slate-400";

export function StoreSyncRefusalsCard({ storeId, data, isError, stuckChanges, now = new Date() }: RefusalsCardProps) {
  const [reason, setReason] = useState<string | null>(null);
  const reasons = data?.reasons;
  const summary = reasons ? refusalsSummary(reasons, stuckChanges) : null;

  let body;
  if (isError) body = <p className={MESSAGE}>Refusals are unavailable for this store right now.</p>;
  else if (!data) body = <p className={MESSAGE}>Loading…</p>;
  else if (!reasons) body = <p className={MESSAGE}>This server doesn&apos;t group refusals yet. It needs the latest server update.</p>;
  else if (reasons.length === 0) body = null;
  else {
    body = (
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {reasons.map((group) => (
          <li key={group.reason} className="flex items-start gap-4 px-5 py-4 sm:px-6">
            <span className="w-12 shrink-0 font-serif text-xl font-bold tabular-nums text-slate-900 dark:text-white">{group.count.toLocaleString()}</span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-slate-900 dark:text-white">{syncReasonName(group.reason)}</p>
              <p className="text-sm text-slate-500 dark:text-slate-400">{refusalGroupLine(group, now)}</p>
            </div>
            <button
              type="button"
              className="min-h-11 shrink-0 px-1 font-semibold text-primary sm:min-h-0"
              aria-label={`See ${syncReasonName(group.reason)}`}
              onClick={() => setReason(group.reason)}
            >
              See
            </button>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <SectionCard title="Why changes were refused" description={summary ?? "Last 7 days, conflicts included"}>
      {body}
      {reason !== null && <SyncRefusalsDialog storeId={storeId} reason={reason} onOpenChange={(open) => !open && setReason(null)} />}
    </SectionCard>
  );
}

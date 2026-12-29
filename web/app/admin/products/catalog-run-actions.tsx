import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  CATALOG_ABANDONED,
  CATALOG_IMPORTS_OFF,
  CATALOG_REFRESH_OFF,
  CATALOG_RUN_ACTION_INFO,
  catalogFailedStoresMessage,
  catalogRunErrorMessage,
  type CatalogRunActionInfo,
} from "@/lib/catalog-run-messages";
import { formatDateSafe } from "@/lib/utils/date-utils";
import type { CatalogData, CatalogLastRun, CatalogRunAction } from "@/lib/types/admin-catalog";

const STATUS_LABEL = { running: "Running", succeeded: "Succeeded", failed: "Failed", abandoned: "Abandoned" } as const;

function lastRunMessage(last: CatalogLastRun) {
  if (last.status === "abandoned") return CATALOG_ABANDONED;
  if (last.status !== "failed") return null;
  const failedStores = last.summary?.failed_stores;
  if (last.error_code === "stores_failed" && typeof failedStores === "number") return catalogFailedStoresMessage(failedStores);
  return catalogRunErrorMessage(last.error_code);
}

function LastRun({ last }: { last: CatalogLastRun | null }) {
  if (!last) return <p className="text-sm text-slate-500 dark:text-slate-400">Never run</p>;
  const message = lastRunMessage(last);
  return (
    <div className="space-y-1 text-sm text-slate-500 dark:text-slate-400">
      <p className="flex flex-wrap items-center gap-2">
        <span>{formatDateSafe(last.finished_at ?? last.started_at, "dd/MM/yyyy HH:mm", "Unknown time")}</span>
        <Badge variant={last.status === "succeeded" ? "default" : "outline"}>{STATUS_LABEL[last.status]}</Badge>
      </p>
      {message && <p className="font-medium text-amber-700 dark:text-amber-300">{message}</p>}
    </div>
  );
}

interface CatalogRunActionsProps {
  data: CatalogData;
  isRunning: boolean;
  onStart: (action: CatalogRunAction) => void;
}

export function CatalogRunActions({ data, isRunning, onStart }: CatalogRunActionsProps) {
  const [pending, setPending] = useState<CatalogRunActionInfo | null>(null);
  const visible = CATALOG_RUN_ACTION_INFO.filter((info) => (info.family === "imports" ? data.imports_enabled : data.refresh_enabled));

  return (
    <div className="space-y-4">
      {!data.imports_enabled && <p className="text-sm font-medium text-slate-600 dark:text-slate-300">{CATALOG_IMPORTS_OFF}</p>}
      {!data.refresh_enabled && <p className="text-sm font-medium text-slate-600 dark:text-slate-300">{CATALOG_REFRESH_OFF}</p>}
      <ul className="divide-y divide-slate-200 dark:divide-slate-800">
        {visible.map((info) => (
          <li key={info.action} className="flex flex-col gap-3 py-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <p className="font-bold text-slate-900 dark:text-white">{info.label}</p>
              <LastRun last={data.last_runs[info.action]} />
            </div>
            <Button className="w-full lg:w-auto" variant="outline" disabled={isRunning} onClick={() => setPending(info)}>
              {info.label}
            </Button>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
        title={pending?.confirmTitle ?? ""}
        description={pending?.confirmText ?? ""}
        confirmLabel="Run"
        variant="default"
        onConfirm={() => pending && onStart(pending.action)}
      />
    </div>
  );
}

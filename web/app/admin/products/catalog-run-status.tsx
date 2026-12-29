import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { CATALOG_REBUILD_WARNING, catalogActionLabel } from "@/lib/catalog-run-messages";
import type { CatalogRunOutcome, CatalogRunProgress } from "@/lib/hooks/use-catalog-runner";
import type { CatalogRunAction } from "@/lib/types/admin-catalog";

const fmt = (n: number) => n.toLocaleString("en-US");

interface CatalogRunStatusProps {
  action: CatalogRunAction | null;
  isRunning: boolean;
  progress: CatalogRunProgress | null;
  paused: string | null;
  outcome: CatalogRunOutcome | null;
  rebuildWarning: boolean;
  onContinue: () => void;
}

export function CatalogRunStatus({ action, isRunning, progress, paused, outcome, rebuildWarning, onContinue }: CatalogRunStatusProps) {
  const label = action ? catalogActionLabel(action) : "Catalog run";
  const indeterminate = !progress || progress.percent === null;
  return (
    <div className="space-y-3">
      {rebuildWarning && (
        <p role="alert" className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800 dark:border-amber-700/50 dark:bg-amber-950/30 dark:text-amber-200">
          {CATALOG_REBUILD_WARNING}
        </p>
      )}
      {isRunning && (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-sm font-medium text-slate-700 dark:text-slate-200">
            <span>{label}</span>
            <span>{!progress ? "Starting..." : progress.total !== null ? `${fmt(progress.processed)} of ${fmt(progress.total)}` : "Working"}</span>
          </div>
          {indeterminate ? (
            <div role="progressbar" aria-label={`${label} progress`} className="h-2 w-full overflow-hidden rounded-full bg-secondary">
              <div className="h-full w-2/5 animate-pulse rounded-full bg-primary" />
            </div>
          ) : (
            <Progress
              aria-label={`${label} progress`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress?.percent ?? 0}
              aria-valuetext={`${fmt(progress?.processed ?? 0)} of ${fmt(progress?.total ?? 0)}`}
              value={progress?.percent ?? 0}
              className="h-2"
            />
          )}
        </div>
      )}
      {paused && (
        <div role="alert" className="flex flex-col gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800 sm:flex-row sm:items-center sm:justify-between dark:border-amber-700/50 dark:bg-amber-950/30 dark:text-amber-200">
          <span>{paused}</span>
          <Button className="w-full sm:w-auto" onClick={onContinue} disabled={isRunning}>
            Continue
          </Button>
        </div>
      )}
      {outcome?.refused && outcome.message && (
        <p role="alert" className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800 dark:border-amber-700/50 dark:bg-amber-950/30 dark:text-amber-200">
          {outcome.message}
        </p>
      )}
    </div>
  );
}

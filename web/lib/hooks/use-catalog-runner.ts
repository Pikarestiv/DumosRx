import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CATALOG_KEY, useCatalogData, useStartCatalogRun, useStepCatalogRun } from "@/lib/hooks/use-admin-catalog";
import {
  CATALOG_CONNECTION_LOST,
  CATALOG_GENERIC_FAILURE,
  catalogRunErrorMessage,
} from "@/lib/catalog-run-messages";
import type { CatalogRun, CatalogRunAction, CatalogRunStatus } from "@/lib/types/admin-catalog";

export interface CatalogRunOutcome {
  status: CatalogRunStatus;
  message: string | null;
  refused: boolean;
}

export interface CatalogRunProgress {
  processed: number;
  total: number | null;
  percent: number | null;
}

const KNOWN_REFUSALS = ["refresh_disabled", "imports_disabled"];

const failure = (error: unknown) => {
  const response = (error as { response?: { status?: number; data?: { error_code?: unknown } } } | null)?.response;
  const code = typeof response?.data?.error_code === "string" ? response.data.error_code : null;
  return { hasResponse: Boolean(response), code };
};

export const catalogProgress = (run: CatalogRun | null): CatalogRunProgress | null => {
  if (!run) return null;
  const percent = run.total && run.total > 0 ? Math.min(100, Math.round((run.processed / run.total) * 100)) : null;
  return { processed: run.processed, total: run.total, percent };
};

export function useCatalogRunner() {
  const queryClient = useQueryClient();
  const startMutation = useStartCatalogRun();
  const stepMutation = useStepCatalogRun();
  const [run, setRun] = useState<CatalogRun | null>(null);
  const [action, setAction] = useState<CatalogRunAction | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [paused, setPaused] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<CatalogRunOutcome | null>(null);
  const [polling, setPolling] = useState(false);
  const data = useCatalogData(polling);
  const alive = useRef(true);
  const busy = useRef(false);
  const resumed = useRef(false);
  const current = useRef<{ run: CatalogRun | null; action: CatalogRunAction | null }>({ run: null, action: null });

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const drive = useCallback(
    async (target: CatalogRunAction, existing: CatalogRun | null) => {
      if (busy.current) return;
      busy.current = true;
      setAction(target);
      setIsRunning(true);
      setPolling(true);
      setPaused(null);
      setOutcome(null);
      try {
        let next = existing ?? (await startMutation.mutateAsync(target));
        while (alive.current) {
          current.current = { run: next, action: target };
          setRun(next);
          if (next.status !== "running") break;
          next = await stepMutation.mutateAsync(next.id);
        }
        if (next.status !== "running") {
          setOutcome({
            status: next.status,
            message: next.status === "succeeded" ? null : catalogRunErrorMessage(next.error_code),
            refused: false,
          });
          await queryClient.invalidateQueries({ queryKey: [CATALOG_KEY] });
        }
      } catch (error) {
        const { hasResponse, code } = failure(error);
        if (code && KNOWN_REFUSALS.includes(code)) {
          setOutcome({ status: "failed", message: catalogRunErrorMessage(code), refused: true });
        } else {
          setPaused(hasResponse ? CATALOG_GENERIC_FAILURE : CATALOG_CONNECTION_LOST);
        }
      } finally {
        busy.current = false;
        if (alive.current) {
          setIsRunning(false);
          setPolling(false);
        }
      }
    },
    [queryClient, startMutation, stepMutation],
  );

  const start = useCallback((target: CatalogRunAction) => drive(target, null), [drive]);

  const resume = useCallback(() => {
    const { run: lastRun, action: lastAction } = current.current;
    if (lastAction) void drive(lastAction, lastRun);
  }, [drive]);

  const active = data.data?.active_run ?? null;
  useEffect(() => {
    if (resumed.current || !active || active.status !== "running") return;
    resumed.current = true;
    void drive(active.action, active);
  }, [active, drive]);

  return { data, run, action, isRunning, paused, progress: catalogProgress(run), outcome, start, resume };
}

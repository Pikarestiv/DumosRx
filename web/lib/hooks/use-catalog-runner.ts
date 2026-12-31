import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CATALOG_KEY, useCatalogData, useStartCatalogRun, useStepCatalogRun } from "@/lib/hooks/use-admin-catalog";
import {
  CATALOG_CONNECTION_LOST,
  CATALOG_ANOTHER_WINDOW,
  CATALOG_FORBIDDEN,
  CATALOG_GENERIC_FAILURE,
  CATALOG_REFUSED,
  CATALOG_RUN_GONE,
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

export const CATALOG_STALL_WAIT_MS = 2500;
export const CATALOG_STALL_LIMIT = 5;

const signature = (run: CatalogRun) => `${run.status}|${run.processed}|${JSON.stringify(run.summary)}`;

const KNOWN_REFUSALS = ["refresh_disabled", "imports_disabled"];

const failure = (error: unknown) => {
  const response = (error as { response?: { status?: number; data?: { error_code?: unknown } } } | null)?.response;
  const code = typeof response?.data?.error_code === "string" ? response.data.error_code : null;
  return { hasResponse: Boolean(response), status: response?.status, code };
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
  const timer = useRef<{ id: ReturnType<typeof setTimeout>; wake: () => void } | null>(null);
  const current = useRef<{ run: CatalogRun | null; action: CatalogRunAction | null }>({ run: null, action: null });

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (timer.current) {
        clearTimeout(timer.current.id);
        timer.current.wake();
      }
    };
  }, []);

  const pause = useCallback(
    (ms: number) =>
      new Promise<void>((wake) => {
        timer.current = { id: setTimeout(wake, ms), wake };
      }),
    [],
  );

  const drive = useCallback(
    async (target: CatalogRunAction, existing: CatalogRun | null) => {
      if (busy.current) return;
      busy.current = true;
      setAction(target);
      setIsRunning(true);
      setPolling(true);
      setPaused(null);
      setOutcome(null);
      if (!existing) {
        current.current = { run: null, action: target };
        setRun(null);
      }
      try {
        let next = existing ?? (await startMutation.mutateAsync(target));
        let unchanged = 0;
        let stalled = false;
        while (alive.current) {
          current.current = { run: next, action: target };
          setRun(next);
          if (next.status !== "running") break;
          if (unchanged >= CATALOG_STALL_LIMIT) {
            stalled = true;
            break;
          }
          if (unchanged > 0) await pause(CATALOG_STALL_WAIT_MS);
          if (!alive.current) break;
          const previous = signature(next);
          next = await stepMutation.mutateAsync(next.id);
          unchanged = signature(next) === previous ? unchanged + 1 : 0;
        }
        if (stalled) {
          setPaused(CATALOG_ANOTHER_WINDOW);
        } else if (next.status !== "running") {
          setOutcome({
            status: next.status,
            message: next.status === "succeeded" ? null : catalogRunErrorMessage(next.error_code),
            refused: false,
          });
          await queryClient.invalidateQueries({ queryKey: [CATALOG_KEY] });
        }
      } catch (error) {
        const { hasResponse, status, code } = failure(error);
        if (code && KNOWN_REFUSALS.includes(code)) {
          setOutcome({ status: "failed", message: catalogRunErrorMessage(code), refused: true });
        } else if (status === 403) {
          setOutcome({ status: "failed", message: CATALOG_FORBIDDEN, refused: true });
        } else if (status === 422) {
          setOutcome({ status: "failed", message: CATALOG_REFUSED, refused: true });
        } else if (status === 404) {
          current.current = { run: null, action: target };
          setRun(null);
          setPaused(CATALOG_RUN_GONE);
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
    [queryClient, startMutation, stepMutation, pause],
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

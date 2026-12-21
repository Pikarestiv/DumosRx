"use client";

import { useCallback, useState } from "react";
import { applyImportPlan, retryImportRecounts, type ApplyImportOptions } from "@/lib/db/queries/product-import";
import type { ImportPlan, ImportRunResult } from "@/lib/product-import/types";

export function useImportRun() {
  const [progress, setProgress] = useState({ completed: 0, total: 0 });
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<ImportRunResult | null>(null);

  const run = useCallback(async (plan: ImportPlan, options: ApplyImportOptions) => {
    const actionableTotal = plan.lines.filter((l) => l.included && l.action !== "conflict").length;
    setProgress({ completed: 0, total: actionableTotal });
    setRunning(true);
    try {
      const res = await applyImportPlan(
        plan,
        (completed, total) => setProgress({ completed, total }),
        options,
      );
      setResult(res);
      return res;
    } finally {
      setRunning(false);
    }
  }, []);

  const retryRecounts = useCallback(
    async (performedBy: string | null) => {
      if (!result?.runId) return;
      const retried = await retryImportRecounts(result.runId, performedBy);
      const retriedByProduct = new Map(retried.map((o) => [o.productId, o]));
      setResult((prev) => {
        if (!prev) return prev;
        const nextOutcomes = (prev.recountOutcomes ?? []).map(
          (o) => retriedByProduct.get(o.productId) ?? o,
        );
        const newlyDone = retried.filter((o) => o.status === "done").length;
        return {
          ...prev,
          stockAdjusted: prev.stockAdjusted + newlyDone,
          recountOutcomes: nextOutcomes,
        };
      });
    },
    [result?.runId],
  );

  const resetRun = useCallback(() => {
    setProgress({ completed: 0, total: 0 });
    setRunning(false);
    setResult(null);
  }, []);

  return { progress, running, result, run, retryRecounts, resetRun };
}

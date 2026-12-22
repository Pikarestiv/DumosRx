"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { loadProductIndex } from "@/lib/db/queries/product-import";
import { buildImportPlan } from "@/lib/product-import/import-plan";
import type {
  BuildImportPlanOptions,
  ImportPlan,
  PlanOverrides,
  PlannedRowInput,
  ProductIndexEntry,
} from "@/lib/product-import/types";

function emptyOverrides(): PlanOverrides {
  return {
    excludedRows: new Set(),
    excludedLines: new Set(),
    includedCopies: new Set(),
    fieldChoices: new Map(),
    useSuggestion: new Set(),
  };
}

export function useImportPlan(
  inputs: readonly PlannedRowInput[],
  options: BuildImportPlanOptions,
  active: boolean,
) {
  const [index, setIndex] = useState<ProductIndexEntry[]>([]);
  const [loadingIndex, setLoadingIndex] = useState(false);
  const [overrides, setOverrides] = useState<PlanOverrides>(emptyOverrides);

  const refreshIndex = useCallback(async () => {
    setLoadingIndex(true);
    try {
      const loaded = await loadProductIndex();
      setIndex(loaded);
    } finally {
      setLoadingIndex(false);
    }
  }, []);

  useEffect(() => {
    if (active) {
      void refreshIndex();
    }
  }, [active, refreshIndex]);

  const plan: ImportPlan = useMemo(
    () => buildImportPlan(inputs, index, options, overrides),
    [inputs, index, options, overrides],
  );

  const toggleLine = useCallback((lineKey: string) => {
    setOverrides((prev) => {
      const next = new Set(prev.excludedLines);
      if (next.has(lineKey)) next.delete(lineKey);
      else next.add(lineKey);
      return { ...prev, excludedLines: next };
    });
  }, []);

  const toggleRow = useCallback((sheetRow: number) => {
    setOverrides((prev) => {
      const next = new Set(prev.excludedRows);
      if (next.has(sheetRow)) next.delete(sheetRow);
      else next.add(sheetRow);
      return { ...prev, excludedRows: next };
    });
  }, []);

  const toggleCopy = useCallback((sheetRow: number) => {
    setOverrides((prev) => {
      const next = new Set(prev.includedCopies);
      if (next.has(sheetRow)) next.delete(sheetRow);
      else next.add(sheetRow);
      return { ...prev, includedCopies: next };
    });
  }, []);

  const setFieldChoice = useCallback((lineKey: string, field: string, value: unknown) => {
    setOverrides((prev) => {
      const next = new Map(prev.fieldChoices);
      const lineMap = new Map(next.get(lineKey) ?? []);
      lineMap.set(field, value);
      next.set(lineKey, lineMap);
      return { ...prev, fieldChoices: next };
    });
  }, []);

  const toggleSuggestion = useCallback((lineKey: string) => {
    setOverrides((prev) => {
      const next = new Set(prev.useSuggestion);
      if (next.has(lineKey)) next.delete(lineKey);
      else next.add(lineKey);
      return { ...prev, useSuggestion: next };
    });
  }, []);

  const resetOverrides = useCallback(() => {
    setOverrides(emptyOverrides());
  }, []);

  return {
    plan,
    loadingIndex,
    refreshIndex,
    overrides,
    toggleLine,
    toggleRow,
    toggleCopy,
    setFieldChoice,
    toggleSuggestion,
    resetOverrides,
  };
}

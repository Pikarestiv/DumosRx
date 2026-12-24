"use client";

import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCatalogRunner } from "@/lib/hooks/use-catalog-runner";
import { CatalogDataCountsGrid } from "./catalog-data-counts";
import { CatalogRunActions } from "./catalog-run-actions";
import { CatalogRunStatus } from "./catalog-run-status";

interface CatalogDataPanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CatalogDataPanel({ open, onOpenChange }: CatalogDataPanelProps) {
  const runner = useCatalogRunner();
  const data = runner.data.data;
  const rebuildWarning =
    (runner.isRunning && runner.action === "rebuild") || ["abandoned", "failed"].includes(data?.last_runs.rebuild?.status ?? "");

  return (
    <section aria-label="Catalog data" className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 lg:p-6">
      <Button
        variant="ghost"
        className="flex w-full items-center justify-between px-0 hover:bg-transparent"
        aria-expanded={open}
        aria-controls="catalog-data-body"
        onClick={() => onOpenChange(!open)}
      >
        <span className="font-serif text-2xl font-bold text-slate-900 dark:text-white">Catalog data</span>
        <ChevronDown className={open ? "rotate-180 transition-transform" : "transition-transform"} aria-hidden />
      </Button>
      {data && (
        <div className="mt-4">
          <CatalogRunStatus
            action={runner.action}
            isRunning={runner.isRunning}
            progress={runner.progress}
            paused={runner.paused}
            outcome={runner.outcome}
            rebuildWarning={rebuildWarning}
            onContinue={runner.resume}
          />
        </div>
      )}
      {open && (
        <div id="catalog-data-body" className="mt-4 space-y-5">
          {runner.data.isError && <p role="alert" className="text-sm font-medium text-amber-700 dark:text-amber-300">Catalog data could not be loaded.</p>}
          {data && (
            <>
              <CatalogDataCountsGrid counts={data.counts} />
              <CatalogRunActions data={data} isRunning={runner.isRunning} onStart={(action) => void runner.start(action)} />
            </>
          )}
        </div>
      )}
    </section>
  );
}

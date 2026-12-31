"use client";

import { useRouter } from "next/navigation";
import { Lightbulb, Lock, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useDailyTip } from "@/lib/hooks/use-daily-tip";
import { useAssistantPanel } from "@/lib/store/use-assistant-panel";
import type { DidYouKnowTipAction } from "@/lib/constants/did-you-know-tips";

const TIP_LINK_CLASS = "min-h-11 h-auto px-0 py-0 has-[>svg]:px-0 text-sm font-semibold";

function runTipAction(action: DidYouKnowTipAction): void {
  switch (action) {
    case "open-assistant":
      useAssistantPanel.getState().open();
      return;
  }
}

export function DidYouKnowCard({ className }: { className?: string }) {
  const router = useRouter();
  const { tip, hasMore, canManageBilling, next, hide } = useDailyTip();
  if (!tip) return null;

  const opensFeature = !tip.isPlanLocked && (tip.href || tip.action);

  return (
    <section
      aria-label="Did you know?"
      className={cn(
        "bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm px-4 pt-2 pb-1 sm:px-5",
        className,
      )}
    >
      <div className="flex items-center gap-2.5">
        <span className="h-8 w-8 shrink-0 rounded-xl bg-amber-500/10 text-amber-700 dark:text-amber-400 flex items-center justify-center">
          <Lightbulb className="h-4 w-4" aria-hidden="true" />
        </span>
        <span className="flex-1 text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
          Did you know?
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Hide tips until tomorrow"
          onClick={hide}
          className="size-11 -mr-3 text-muted-foreground"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
      <h2 className="mt-1 text-[15px] font-semibold leading-snug text-foreground">{tip.title}</h2>
      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{tip.description}</p>
      {tip.planBadge && (
        <span className="mt-2 inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
          <Lock className="h-3 w-3" aria-hidden="true" />
          {tip.planBadge}
        </span>
      )}
      <div className="flex items-center justify-between gap-3">
        {opensFeature ? (
          <Button
            type="button"
            variant="link"
            className={`${TIP_LINK_CLASS} text-primary`}
            onClick={() => {
              if (tip.href) router.push(tip.href);
              else if (tip.action) runTipAction(tip.action);
            }}
          >
            {tip.actionLabel ?? "Open"}
          </Button>
        ) : tip.isPlanLocked && canManageBilling ? (
          <Button
            type="button"
            variant="link"
            className={`${TIP_LINK_CLASS} text-amber-700 dark:text-amber-400`}
            onClick={() => router.push("/settings/billing")}
          >
            View upgrade plans
          </Button>
        ) : (
          <span />
        )}
        {hasMore && (
          <Button
            type="button"
            variant="link"
            onClick={next}
            className={`${TIP_LINK_CLASS} text-muted-foreground`}
          >
            Next tip
          </Button>
        )}
      </div>
    </section>
  );
}

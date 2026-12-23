"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, ChevronLeft, ChevronRight, Lightbulb, Lock, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/context/auth-context";
import { useStore } from "@/lib/context/store-context";
import { useFeatureGate } from "@/lib/hooks/use-feature-gate";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { useAssistantPanel } from "@/lib/store/use-assistant-panel";
import {
  selectVisibleDidYouKnowTips,
  shuffleDidYouKnowTips,
  type DidYouKnowTipAction,
} from "@/lib/constants/did-you-know-tips";

const TIP_LINK_CLASS = "h-auto px-0 py-0 has-[>svg]:px-0 text-[12.5px] font-semibold gap-1";

function runTipAction(action: DidYouKnowTipAction): void {
  switch (action) {
    case "open-assistant":
      useAssistantPanel.getState().open();
      return;
  }
}

const DISMISSED_SESSION_KEY = "drx_did_you_know_dismissed";
const AUTO_ROTATE_INTERVAL_MS = 8000;

function readSessionDismissed(): boolean {
  if (typeof sessionStorage === "undefined") return false;
  try {
    return sessionStorage.getItem(DISMISSED_SESSION_KEY) === "1";
  } catch {
    return false;
  }
}

function writeSessionDismissed(): void {
  if (typeof sessionStorage === "undefined") return;
  try {
    sessionStorage.setItem(DISMISSED_SESSION_KEY, "1");
  } catch {}
}

export function DidYouKnowCard() {
  const router = useRouter();
  const { user, permissionGroup } = useAuth();
  const { storeType } = useStore();
  const gates = useFeatureGate();
  const canManageBilling = useHasPermission("manage_billing");

  const tips = useMemo(
    () =>
      selectVisibleDidYouKnowTips({
        user,
        permissionGroup,
        storeType,
        gates: {
          canUseProformaQuotes: gates.canUseProformaQuotes,
          canUseAuditMode: gates.canUseAuditMode,
          canUseAdvancedReports: gates.canUseAdvancedReports,
          canUseProcurement: gates.canUseProcurement,
          canUseExpenses: gates.canUseExpenses,
          canUseResellerCommission: gates.canUseResellerCommission,
          canUseAiAssistant: gates.canUseAiAssistant,
          canAccessLoyaltyProgramPlan: gates.canAccessLoyaltyProgramPlan,
          canUseEcommerce: gates.canUseEcommerce,
          canCreateCustomPermissionGroups: gates.canCreateCustomPermissionGroups,
          canManageMultiStore: gates.canManageMultiStore,
        },
      }),
    [
      user,
      permissionGroup,
      storeType,
      gates.canUseProformaQuotes,
      gates.canUseAuditMode,
      gates.canUseAdvancedReports,
      gates.canUseProcurement,
      gates.canUseExpenses,
      gates.canUseResellerCommission,
      gates.canUseAiAssistant,
      gates.canAccessLoyaltyProgramPlan,
      gates.canUseEcommerce,
      gates.canCreateCustomPermissionGroups,
      gates.canManageMultiStore,
    ],
  );

  const randomizedTips = useMemo(() => shuffleDidYouKnowTips(tips), [tips]);

  const [dismissed, setDismissed] = useState(readSessionDismissed);
  const [stepOffset, setStepOffset] = useState(0);
  const [isPaused, setIsPaused] = useState(false);

  useEffect(() => {
    if (dismissed || isPaused || randomizedTips.length <= 1) return;
    const timer = setInterval(() => {
      setStepOffset((prev) => prev + 1);
    }, AUTO_ROTATE_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [dismissed, isPaused, randomizedTips.length, stepOffset]);

  if (dismissed || randomizedTips.length === 0) return null;

  const activeIndex = ((stepOffset % randomizedTips.length) + randomizedTips.length) % randomizedTips.length;
  const activeTip = randomizedTips[activeIndex];

  return (
    <section
      aria-label="Feature tip"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onFocusCapture={() => setIsPaused(true)}
      onBlurCapture={() => setIsPaused(false)}
      className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm px-4 py-3.5 sm:px-5 sm:py-4"
    >
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3 gap-y-2 sm:gap-y-1">
        <div className="col-start-1 row-start-1 h-9 w-9 shrink-0 rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center sm:row-span-2 sm:mt-0.5">
          <Lightbulb className="h-4 w-4" aria-hidden="true" />
        </div>
        <div className="col-start-2 row-start-1 flex min-w-0 flex-wrap items-center gap-2 self-center sm:self-start sm:pt-0.5">
          <span className="text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
            Did you know?
          </span>
          {activeTip.planBadge && (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
              <Lock className="h-2.5 w-2.5" aria-hidden="true" />
              {activeTip.planBadge}
            </span>
          )}
        </div>
        <div className="col-start-3 row-start-1 flex shrink-0 items-center gap-1 self-start sm:row-span-2">
          {tips.length > 1 && (
            <>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Previous feature tip"
                onClick={() => setStepOffset((prev) => prev - 1)}
                className="h-7 w-7 pointer-coarse:size-9 text-muted-foreground"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Next feature tip"
                onClick={() => setStepOffset((prev) => prev + 1)}
                className="h-7 w-7 pointer-coarse:size-9 text-muted-foreground"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Dismiss feature tips for this session"
            onClick={() => {
              writeSessionDismissed();
              setDismissed(true);
            }}
            className="h-7 w-7 pointer-coarse:size-9 text-muted-foreground"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </div>
        <div data-tip-body="" className="col-span-3 row-start-2 min-w-0 space-y-1 sm:col-span-1 sm:col-start-2">
          <h2 className="text-[14px] font-semibold text-foreground leading-snug">
            {activeTip.title}
          </h2>
          <p className="text-[12.5px] text-muted-foreground leading-relaxed">
            {activeTip.description}
          </p>
          <div className="pt-1 flex items-center gap-3 flex-wrap">
            {!activeTip.isPlanLocked && (activeTip.href || activeTip.action) && (
              <Button
                type="button"
                variant="link"
                size="sm"
                className={`${TIP_LINK_CLASS} text-primary`}
                onClick={() => {
                  if (activeTip.href) router.push(activeTip.href);
                  else if (activeTip.action) runTipAction(activeTip.action);
                }}
              >
                {activeTip.actionLabel ?? "Explore feature"}
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            )}
            {activeTip.isPlanLocked && canManageBilling && (
              <Button
                type="button"
                variant="link"
                size="sm"
                className={`${TIP_LINK_CLASS} text-amber-700 dark:text-amber-400`}
                onClick={() => router.push("/settings/billing")}
              >
                View upgrade plans
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

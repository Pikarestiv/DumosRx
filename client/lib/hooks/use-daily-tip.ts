"use client";

import { useState } from "react";
import { useAuth } from "@/lib/context/auth-context";
import { useStore } from "@/lib/context/store-context";
import { useFeatureGate } from "@/lib/hooks/use-feature-gate";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { getLocalTodayDate } from "@/lib/utils";
import { selectVisibleDidYouKnowTips, type ResolvedDidYouKnowTip } from "@/lib/constants/did-you-know-tips";
import { dailyTipIndex, readDailyTipState, writeDailyTipState, type DailyTipState } from "@/lib/utils/daily-tip";

export interface DailyTip {
  tip: ResolvedDidYouKnowTip | null;
  hasMore: boolean;
  canManageBilling: boolean;
  next: () => void;
  hide: () => void;
}

export function useDailyTip(): DailyTip {
  const { user, permissionGroup } = useAuth();
  const { storeType } = useStore();
  const gates = useFeatureGate();
  const canManageBilling = useHasPermission("manage_billing");
  const userId = user?.id ?? "";
  const today = getLocalTodayDate();

  const tips = selectVisibleDidYouKnowTips({ user, permissionGroup, storeType, gates }).filter(
    (tip) => !tip.isPlanLocked || canManageBilling,
  );

  const [stored, setStored] = useState<{ key: string; state: DailyTipState } | null>(null);
  const stateKey = `${userId}|${today}`;
  const state = stored?.key === stateKey ? stored.state : readDailyTipState(userId, today);

  const save = (nextState: DailyTipState) => {
    if (userId) writeDailyTipState(userId, nextState);
    setStored({ key: stateKey, state: nextState });
  };

  const index = dailyTipIndex(tips.length, userId, today, state.offset);
  return {
    tip: state.hiddenDay === today || index < 0 ? null : tips[index],
    hasMore: tips.length > 1,
    canManageBilling,
    next: () => save({ ...state, offset: state.offset + 1 }),
    hide: () => save({ ...state, hiddenDay: today }),
  };
}

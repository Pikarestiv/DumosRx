"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { readFailureRows, type SyncActivityRow } from "@/lib/db/queries/sync-activity";
import { useSyncActivityLists } from "@/lib/hooks/use-sync-activity";
import { useFormatCurrency } from "@/lib/hooks/use-format-currency";
import { useSharedNow } from "@/lib/hooks/use-shared-now";
import type { SyncSummaryState } from "@/lib/hooks/use-sync-summary";
import { settingsTabRoute } from "@/lib/constants/settings-tabs";
import { APP_VERSION } from "@/lib/constants";
import { getDeviceId } from "@/lib/utils/device-id";
import { getDeviceLabel } from "@/lib/utils/device-label";
import type { StuckCard } from "@/lib/utils/sync-activity";
import { NeedsYouSection } from "./needs-you-section";
import { OnTheWaySection } from "./on-the-way-section";

function supportText(card: StuckCard, rows: SyncActivityRow[]): string {
  return [
    `Sync refusal: ${card.tableName} ${card.operation} x${card.count}`,
    `Reason code: ${card.code}`,
    `Attempts: ${card.attempts}`,
    `First made: ${card.oldest ?? "unknown"}`,
    `Records: ${rows.map((row) => row.record_id).join(", ") || "open Details first"}`,
    `App: ${APP_VERSION}`,
    `Device: ${getDeviceLabel()} (${getDeviceId()})`,
  ].join("\n");
}

export function SyncActivitySections({
  summary,
  onSyncNow,
  onSignIn,
}: {
  summary: SyncSummaryState;
  onSyncNow: () => void;
  onSignIn: () => void;
}) {
  const router = useRouter();
  const now = useSharedNow();
  const formatMoney = useFormatCurrency();
  const lists = useSyncActivityLists(summary.visible, summary.syncing, summary.online, onSyncNow);

  const loadRows = useCallback((card: StuckCard) => readFailureRows(card.tableName, card.operation, card.errors), []);
  const onFix = useCallback(
    (card: StuckCard) => {
      if (card.fix === "sign_in") onSignIn();
      if (card.fix === "app_update") router.push(settingsTabRoute("app-updates"));
      if (card.fix === "billing") router.push(settingsTabRoute("billing"));
    },
    [onSignIn, router],
  );

  return (
    <>
      <NeedsYouSection cards={summary.cards} loadRows={loadRows} onFix={onFix} supportText={supportText} />
      <OnTheWaySection lists={lists} total={Math.max(0, summary.visible - summary.stuckChanges)} now={now} formatMoney={formatMoney} />
    </>
  );
}

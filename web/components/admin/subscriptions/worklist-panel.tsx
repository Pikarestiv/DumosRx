"use client";

import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { StorePagination } from "@/components/admin/stores/store-pagination";
import { ChangePlanDialog } from "@/components/admin/stores/change-plan-dialog";
import { StoreLoadDialog } from "@/components/admin/stores/store-load-dialog";
import { EndTrialDialog } from "@/components/admin/end-trial-dialog";
import { SendNotificationDialog } from "@/components/admin/users/send-notification-dialog";
import { useAdminSubscriptionBucket } from "@/lib/api/admin-hooks-subscriptions";
import { useResettingPage } from "@/hooks/use-resetting-page";
import { useStoreSummary } from "@/hooks/use-store-summary";
import { useNotifyUserMutation } from "@/lib/api/admin-hooks-users";
import type { AdminUser } from "@/lib/types/admin";
import { WorklistTable } from "./worklist-table";
import type { SubscriptionBucket, SubscriptionWorklistRow } from "@/lib/types/admin";

interface WorklistPanelProps {
  bucket: SubscriptionBucket;
  days: number;
  canGrantTrials: boolean;
  canNotify: boolean;
}

const asAdminUser = (row: SubscriptionWorklistRow): AdminUser => ({
  id: row.user_id,
  name: row.owner_name,
  email: row.email,
  role: "Store Owner",
  role_slug: "store_owner",
  store: row.store_name ?? undefined,
  store_id: row.store_id,
  status: "Active",
});

export function WorklistPanel({ bucket, days, canGrantTrials, canNotify }: WorklistPanelProps) {
  const [page, setPage] = useResettingPage(days);
  const [planTarget, setPlanTarget] = useState<SubscriptionWorklistRow | null>(null);
  const [notifyTarget, setNotifyTarget] = useState<SubscriptionWorklistRow | null>(null);
  const [endTrialTarget, setEndTrialTarget] = useState<SubscriptionWorklistRow | null>(null);

  const { data, isLoading, isError, refetch } = useAdminSubscriptionBucket(bucket, days, page);
  const planStore = useStoreSummary(planTarget?.store_id ?? null);
  const notify = useNotifyUserMutation();

  const rows = data?.data ?? [];
  const meta = data?.meta;

  return (
    <Card className="bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 shadow-sm">
      <CardContent className="p-0">
        <div className="overflow-x-auto">
          <WorklistTable
            rows={rows}
            bucket={bucket}
            isLoading={isLoading}
            isError={isError}
            canGrantTrials={canGrantTrials}
            canNotify={canNotify}
            onChangePlan={setPlanTarget}
            onEndTrial={setEndTrialTarget}
            onNotify={setNotifyTarget}
          />
        </div>

        {meta && <StorePagination meta={meta} onPageChange={setPage} />}
      </CardContent>

      <StoreLoadDialog
        open={planTarget !== null && !planStore.summary}
        title="Change plan"
        isError={planStore.isError}
        onRetry={planStore.retry}
        onOpenChange={(open) => !open && setPlanTarget(null)}
      />
      <ChangePlanDialog
        store={planTarget ? planStore.summary : null}
        isOpen={planTarget !== null}
        onOpenChange={(open) => !open && setPlanTarget(null)}
        onChanged={() => void refetch()}
      />

      <EndTrialDialog
        open={endTrialTarget !== null}
        onOpenChange={(open) => !open && setEndTrialTarget(null)}
        target={endTrialTarget ? { kind: "users", id: endTrialTarget.user_id } : null}
        targetName={endTrialTarget?.owner_name}
      />

      <SendNotificationDialog
        isOpen={notifyTarget !== null}
        onOpenChange={(open) => !open && setNotifyTarget(null)}
        selectedUser={notifyTarget ? asAdminUser(notifyTarget) : null}
        setSelectedUser={() => setNotifyTarget(null)}
        notifyMutation={notify}
      />
    </Card>
  );
}

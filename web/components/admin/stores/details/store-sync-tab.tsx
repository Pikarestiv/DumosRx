"use client";

import type { AdminStoreDetail } from "@/lib/types/admin";
import { LatestBuildShaProvider } from "@/components/admin/stores/details/store-detail-primitives";
import { useAdminStoreSyncHealth, useStoreSyncDevices } from "@/lib/api/admin-hooks-sync";
import { useAdminAuthStore, checkHasPermission } from "@/lib/store/use-admin-auth-store";
import { useAdminClientVersion } from "@/lib/api/release-hooks";
import { StoreSyncNeedsYouCard } from "./store-sync-needs-you-card";
import { StoreSyncDevicesCard } from "./store-sync-devices-card";
import { StoreSyncStoppedGroup } from "./store-sync-stopped-group";
import { StoreSyncLastSevenDays } from "./store-sync-last-7-days";
import { StoreSyncRefusalsCard } from "./store-sync-refusals-card";

function SyncTabBody({ store }: { store: AdminStoreDetail }) {
  const { data: clientVersion } = useAdminClientVersion();
  const devices = useStoreSyncDevices(store.id);
  const health = useAdminStoreSyncHealth(store.id);
  const summary = devices.data?.summary ?? store.operational_metrics?.sync_state;

  return (
    <LatestBuildShaProvider value={clientVersion?.build_sha}>
      <div className="space-y-6">
        <StoreSyncNeedsYouCard storeId={store.id} data={devices.data} />
        <StoreSyncDevicesCard
          storeId={store.id}
          currency={store.currency}
          data={devices.data}
          isLoading={devices.isLoading}
          error={devices.error}
          stopped={
            devices.data && (
              <StoreSyncStoppedGroup
                storeId={store.id}
                stopped={devices.data.stopped}
                openByDefault={devices.data.devices.length === 0}
              />
            )
          }
        />
        <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-2">
          <StoreSyncLastSevenDays data={health.data} isError={health.isError} />
          <StoreSyncRefusalsCard
            storeId={store.id}
            data={health.data}
            isError={health.isError}
            stuckChanges={summary?.counts?.stuck_changes ?? 0}
          />
        </div>
      </div>
    </LatestBuildShaProvider>
  );
}

export function StoreSyncTab({ store }: { store: AdminStoreDetail }) {
  const { user } = useAdminAuthStore();
  if (!checkHasPermission(user as never, "view_platform_health")) return null;
  return <SyncTabBody store={store} />;
}

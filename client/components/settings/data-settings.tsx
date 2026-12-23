"use client";

import { Cloud, CloudOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ServerSelector } from "@/components/ui/server-selector";
import { SettingRow, SettingsCard, WRAP_ROW, WRAP_ROW_TEXT } from "@/components/settings/shared/settings-card";
import { useFeatureGate } from "@/lib/hooks/use-feature-gate";
import { getLastSyncTime } from "@/lib/storage-keys";
import { formatDateSafe } from "@/lib/utils/date-utils";
import { cn } from "@/lib/utils";
import { DataSettingsAutoSync } from "./data-settings-auto-sync";
import { DataSettingsSyncMaintenance } from "./data-settings-sync-maintenance";
import { DataSettingsBackups } from "./data-settings-backups";
import { SyncActivityCard } from "./sync-activity/sync-activity-card";

interface DataSettingsProps {
  isCloudLinked: boolean;
  handleSync: () => void;
  handleForceFullResync: () => void;
  setIsCloudLinkOpen: (val: boolean) => void;
  handleDownloadBackup: () => void;
  handleRestoreBackup: (e: React.ChangeEvent<HTMLInputElement>) => void;
  handleRestoreBackupTauri: () => void;
  handleUndoLastRestore?: () => void;
  isTauri: boolean;
  autoSyncEnabled: boolean;
  setAutoSyncEnabled: (val: boolean) => void;
  autoSyncInterval: string;
  setAutoSyncInterval: (val: string) => void;
  handleSaveAutoSyncSettings: (enabled: boolean, interval: string) => void;
  setSyncAfterLink?: (val: boolean) => void;
}

function SyncStatus({
  isCloudLinked,
  onSync,
  onLink,
}: {
  isCloudLinked: boolean;
  onSync: () => void;
  onLink: () => void;
}) {
  const lastSync = isCloudLinked ? getLastSyncTime() : null;
  return (
    <div className={cn(WRAP_ROW, "gap-4 px-5 py-5 sm:px-6")}>
      <div className={cn(WRAP_ROW_TEXT, "flex items-center gap-4")}>
        <div
          className={
            isCloudLinked
              ? "flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40"
              : "flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 text-amber-600 dark:bg-amber-950/40"
          }
        >
          {isCloudLinked ? <Cloud className="h-5 w-5" /> : <CloudOff className="h-5 w-5" />}
        </div>
        <div className="min-w-0">
          <p className="font-semibold">{isCloudLinked ? "Linked to the cloud" : "Not linked to the cloud"}</p>
          <p className="text-sm text-muted-foreground">
            {isCloudLinked
              ? `Last synced ${formatDateSafe(lastSync, "dd/MM/yyyy HH:mm", "never")}`
              : "Link this device to back it up and share data with your other devices."}
          </p>
        </div>
      </div>
      {isCloudLinked ? (
        <Button variant="outline" onClick={onSync}>
          Sync now
        </Button>
      ) : (
        <Button onClick={onLink}>Link this device</Button>
      )}
    </div>
  );
}

export function DataSettings(props: DataSettingsProps) {
  const { canCloudSync, minimumSyncIntervalMinutes, getUpgradeMessage } = useFeatureGate();

  return (
    <>
      <SettingsCard>
        <SyncStatus
          isCloudLinked={props.isCloudLinked}
          onSync={props.handleSync}
          onLink={() => {
            props.setSyncAfterLink?.(false);
            props.setIsCloudLinkOpen(true);
          }}
        />
        {!canCloudSync && (
          <p className="px-5 py-4 text-sm text-amber-800 sm:px-6 dark:text-amber-300">
            Your plan doesn&apos;t include cloud backups or sync between devices.{" "}
            {getUpgradeMessage("cloud_sync", "Upgrade your plan to protect your data in the cloud.")}
          </p>
        )}
        <DataSettingsAutoSync
          canCloudSync={canCloudSync}
          minimumSyncIntervalMinutes={minimumSyncIntervalMinutes}
          autoSyncEnabled={props.autoSyncEnabled}
          setAutoSyncEnabled={props.setAutoSyncEnabled}
          autoSyncInterval={props.autoSyncInterval}
          setAutoSyncInterval={props.setAutoSyncInterval}
          saveAutoSync={props.handleSaveAutoSyncSettings}
        />
      </SettingsCard>

      <SyncActivityCard onSyncNow={props.handleSync} />

      <DataSettingsBackups
        isTauri={props.isTauri}
        handleDownloadBackup={props.handleDownloadBackup}
        handleRestoreBackup={props.handleRestoreBackup}
        handleRestoreBackupTauri={props.handleRestoreBackupTauri}
        handleUndoLastRestore={props.handleUndoLastRestore}
      />

      {props.isCloudLinked && (
        <SettingsCard title="Troubleshooting">
          <DataSettingsSyncMaintenance handleForceFullResync={props.handleForceFullResync} />
        </SettingsCard>
      )}

      {process.env.NODE_ENV !== "production" && (
        <SettingsCard title="Developer" description="Development builds only. Never shown in a production build.">
          <SettingRow title="API Server" description="Which backend this build talks to.">
            <ServerSelector />
          </SettingRow>
        </SettingsCard>
      )}
    </>
  );
}

"use client";

import { ServerSelector } from "@/components/ui/server-selector";
import { SettingRow, SettingsCard } from "@/components/settings/shared/settings-card";
import { useFeatureGate } from "@/lib/hooks/use-feature-gate";
import { useSyncSummary } from "@/lib/hooks/use-sync-summary";
import { useSharedNow } from "@/lib/hooks/use-shared-now";
import { DataSettingsAutoSync } from "./data-settings-auto-sync";
import { DataSettingsSyncMaintenance } from "./data-settings-sync-maintenance";
import { DataSettingsBackups } from "./data-settings-backups";
import { SyncStatusHeader } from "./sync-activity/sync-status-header";
import { SyncActivitySections } from "./sync-activity/sync-activity-sections";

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

export function DataSettings(props: DataSettingsProps) {
  const { canCloudSync, minimumSyncIntervalMinutes, getUpgradeMessage } = useFeatureGate();
  const summary = useSyncSummary();
  const now = useSharedNow();
  const openLink = () => {
    props.setSyncAfterLink?.(false);
    props.setIsCloudLinkOpen(true);
  };

  return (
    <>
      <SettingsCard>
        <SyncStatusHeader
          summary={summary}
          isCloudLinked={props.isCloudLinked}
          onSync={props.handleSync}
          onLink={openLink}
          now={now}
        />
        {!canCloudSync && !summary.planRefusal && (
          <p className="px-5 py-4 text-sm text-amber-800 sm:px-6 dark:text-amber-300">
            Your plan doesn&apos;t include cloud backups or sync between devices.{" "}
            {getUpgradeMessage("cloud_sync", "Upgrade your plan to protect your data in the cloud.")}
          </p>
        )}
        {summary.planRefusal === "sync_disabled" && (
          <p className="px-5 pb-4 text-sm text-muted-foreground sm:px-6">{getUpgradeMessage("cloud_sync", "")}</p>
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

      <SyncActivitySections summary={summary} onSyncNow={props.handleSync} onSignIn={openLink} />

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

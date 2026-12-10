"use client";

import { useRef, useState } from "react";
import { Download, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { SettingRow, SettingsCard } from "@/components/settings/shared/settings-card";
import { useFeatureGate } from "@/lib/hooks/use-feature-gate";
import { isRestoreUndoOffered, withdrawRestoreUndo } from "@/lib/utils/post-restore-notice";

export const RESTORE_CONFIRM_DESCRIPTION =
  "Everything on this device is replaced with the backup: products, sales, customers and expenses. Anything on this device that hasn't synced to the cloud yet is lost.";

interface DataSettingsBackupsProps {
  isTauri: boolean;
  handleDownloadBackup: () => void;
  handleRestoreBackup: (e: React.ChangeEvent<HTMLInputElement>) => void;
  handleRestoreBackupTauri: () => void;
  handleUndoLastRestore?: () => void;
}

export function DataSettingsBackups({
  isTauri,
  handleDownloadBackup,
  handleRestoreBackup,
  handleRestoreBackupTauri,
  handleUndoLastRestore,
}: DataSettingsBackupsProps) {
  const { withRestriction } = useFeatureGate();
  const [pendingRestoreFile, setPendingRestoreFile] = useState<File | null>(null);
  const [showTauriRestoreConfirm, setShowTauriRestoreConfirm] = useState(false);
  const [showUndoConfirm, setShowUndoConfirm] = useState(false);
  const [undoOffered, setUndoOffered] = useState(() => !isTauri && isRestoreUndoOffered());
  const restoreInputRef = useRef<HTMLInputElement>(null);

  const clearRestoreInput = () => {
    if (restoreInputRef.current) restoreInputRef.current.value = "";
  };

  return (
    <>
      {undoOffered && handleUndoLastRestore && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-amber-200 bg-amber-50 px-5 py-4 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <p className="text-sm">
            <span className="font-semibold">Restored from a backup.</span> You can undo this until you close DumosRx.
          </p>
          <div className="flex gap-2">
            <Button
              variant="ghost"
              onClick={() => {
                withdrawRestoreUndo();
                setUndoOffered(false);
              }}
            >
              Dismiss
            </Button>
            <Button variant="outline" onClick={() => setShowUndoConfirm(true)}>
              Undo restore
            </Button>
          </div>
        </div>
      )}

      <SettingsCard title="Backups" description="A backup file holds everything stored on this device.">
        <SettingRow inline title="Download a backup" description="Saves a .drx file you can keep somewhere safe.">
          <Button variant="outline" onClick={withRestriction(handleDownloadBackup)}>
            <Download className="h-4 w-4" />
            Download
          </Button>
        </SettingRow>
        <SettingRow inline title="Restore from a backup" description="Replaces everything on this device with a .drx file.">
          {isTauri ? (
            <Button variant="outline" onClick={withRestriction(() => setShowTauriRestoreConfirm(true))}>
              <Upload className="h-4 w-4" />
              Restore…
            </Button>
          ) : (
            <div className="relative shrink-0">
              <Button variant="outline" asChild>
                <label htmlFor="restore-db" className="cursor-pointer">
                  <Upload className="h-4 w-4" />
                  Restore…
                </label>
              </Button>
              <input
                ref={restoreInputRef}
                type="file"
                id="restore-db"
                className="hidden"
                accept=".drx"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) setPendingRestoreFile(file);
                }}
              />
            </div>
          )}
        </SettingRow>
      </SettingsCard>

      <ConfirmDialog
        open={showTauriRestoreConfirm}
        onOpenChange={setShowTauriRestoreConfirm}
        title="Restore from a backup?"
        description={`${RESTORE_CONFIRM_DESCRIPTION} The desktop app can't undo a restore.`}
        confirmLabel="Choose backup file"
        onConfirm={handleRestoreBackupTauri}
      />

      <ConfirmDialog
        open={pendingRestoreFile !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingRestoreFile(null);
            clearRestoreInput();
          }
        }}
        title="Restore from a backup?"
        description={`${RESTORE_CONFIRM_DESCRIPTION} You can undo it until you close DumosRx.`}
        confirmLabel="Restore"
        onConfirm={() => {
          const file = pendingRestoreFile;
          if (!file) return;
          handleRestoreBackup({ target: { files: [file] } } as unknown as React.ChangeEvent<HTMLInputElement>);
          setPendingRestoreFile(null);
          clearRestoreInput();
        }}
      />

      <ConfirmDialog
        open={showUndoConfirm}
        onOpenChange={setShowUndoConfirm}
        title="Undo the restore?"
        description="This device goes back to the data it had just before the restore. Anything changed since the restore is lost."
        confirmLabel="Undo restore"
        onConfirm={() => handleUndoLastRestore?.()}
      />
    </>
  );
}

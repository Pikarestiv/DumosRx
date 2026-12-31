"use client";

import { useEffect, useState } from "react";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { unsyncedTitle } from "@/components/auth/store-switch-confirm-dialog";
import { getUnsyncedSummary, hasUnsyncedChanges, type UnsyncedSummary } from "@/lib/db/queries/unsynced-summary";
import type { DeviceUpload } from "@/lib/cloud-link-pending";

interface DeviceUploadConfirmDialogProps {
  upload: DeviceUpload | null;
  onConfirm: () => void;
  onCancel: () => void;
}

export function DeviceUploadConfirmDialog({ upload, ...props }: DeviceUploadConfirmDialogProps) {
  return upload ? <DeviceUploadBody upload={upload} {...props} /> : null;
}

function DeviceUploadBody({ upload, onConfirm, onCancel }: DeviceUploadConfirmDialogProps & { upload: DeviceUpload }) {
  const [summary, setSummary] = useState<UnsyncedSummary | null>(null);

  useEffect(() => {
    let cancelled = false;
    void getUnsyncedSummary().then((found) => {
      if (!cancelled) setSummary(found);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <AlertDialog open onOpenChange={(isOpen) => !isOpen && onCancel()}>
      <AlertDialogContent className="bg-background/95 backdrop-blur-sm border shadow-sm">
        <AlertDialogHeader>
          <AlertDialogTitle>Upload this device&apos;s store to {upload.accountEmail}?</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-3 text-sm leading-relaxed text-muted-foreground">
              <p>
                <strong className="text-foreground font-semibold">&ldquo;{upload.storeNames}&rdquo;</strong> was set up on
                this device and has never reached DumosRx Cloud. {upload.accountEmail} already has other stores.
              </p>
              {summary !== null && hasUnsyncedChanges(summary) && (
                <p className="font-semibold text-foreground">{unsyncedTitle(summary)}.</p>
              )}
              <p>
                Uploading adds the store, with its products, staff and sales, to this account. If this isn&apos;t the
                owner&apos;s account, cancel.
              </p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button onClick={onConfirm} disabled={summary === null}>
            Upload to this account
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

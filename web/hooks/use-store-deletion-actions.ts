import { useRef, useState } from "react";
import { toast } from "sonner";
import {
  useArchiveStoreMutation,
  usePurgeStoreMutation,
  useRestoreStoreMutation,
} from "@/lib/api/admin-hooks-stores";
import type { AdminStoreSummary } from "@/lib/types/admin";

export function useStoreDeletionActions(onChanged: () => void, onPurged: () => void = onChanged) {
  const [archiveTarget, setArchiveTarget] = useState<AdminStoreSummary | null>(null);
  const [purgeTarget, setPurgeTarget] = useState<AdminStoreSummary | null>(null);

  const archiveMutation = useArchiveStoreMutation();
  const restoreMutation = useRestoreStoreMutation();
  const purgeMutation = usePurgeStoreMutation();
  const purgeInFlight = useRef(false);

  const fail = (message: string) => (err: Error) =>
    toast.error("Action Failed", { description: err.message || message });

  const confirmArchive = (reason: string) => {
    if (!archiveTarget) return;

    archiveMutation.mutate(
      { id: archiveTarget.id, reason: reason || undefined },
      {
        onSuccess: () => {
          toast.success("Store Archived", {
            description: `${archiveTarget.name} is archived and signed out. Nothing was deleted.`,
          });
          setArchiveTarget(null);
          onChanged();
        },
        onError: fail("Failed to archive store."),
      },
    );
  };

  const confirmPurge = (confirmation: string) => {
    if (!purgeTarget || purgeInFlight.current) return;
    purgeInFlight.current = true;

    purgeMutation.mutate(
      { id: purgeTarget.id, confirmation },
      {
        onSuccess: () => {
          toast.success("Store Deleted", {
            description: `${purgeTarget.name} and all of its records were permanently removed.`,
          });
          setPurgeTarget(null);
          onPurged();
        },
        onError: fail("Failed to permanently delete store."),
        onSettled: () => {
          purgeInFlight.current = false;
        },
      },
    );
  };

  const restore = (store: AdminStoreSummary) => {
    if (restoreMutation.isPending) return;

    restoreMutation.mutate(store.id, {
      onSuccess: (result) => {
        if (result?.was_suspended) {
          toast.warning("Store Restored — Still Suspended", {
            description: `${store.name} is out of the archive but remains suspended${
              result.suspension_reason ? `: ${result.suspension_reason}` : ""
            }. Unsuspend it before its team can sign in.`,
          });
        } else {
          toast.success("Store Restored", { description: `${store.name} is active again.` });
        }
        onChanged();
      },
      onError: fail("Failed to restore store."),
    });
  };

  return {
    archiveTarget,
    purgeTarget,
    handleArchive: setArchiveTarget,
    handlePurge: setPurgeTarget,
    handleRestore: restore,
    closeArchive: () => setArchiveTarget(null),
    closePurge: () => setPurgeTarget(null),
    confirmArchive,
    confirmPurge,
    isArchiving: archiveMutation.isPending,
    isPurging: purgeMutation.isPending,
  };
}

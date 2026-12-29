"use client";

import type { ComponentProps } from "react";
import { SuspendStoreDialog, BillingHistoryDialog } from "@/components/admin/stores/store-dialogs";
import {
  ArchiveStoreDialog,
  PurgeStoreDialog,
} from "@/components/admin/stores/store-delete-dialogs";
import { SharedGrantTrialDialog } from "@/components/admin/shared-grant-trial-dialog";
import { SharedActivatePlanDialog } from "@/components/admin/shared-activate-plan-dialog";
import { EndTrialDialog } from "@/components/admin/end-trial-dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { StoreRelinkCodeDialog } from "@/components/admin/stores/store-relink-code-dialog";
import { DemoSlugDialog } from "@/components/admin/stores/demo-slug-dialog";
import type { useStoreDeletionActions } from "@/hooks/use-store-deletion-actions";
import type { useStoreImpersonation } from "@/hooks/use-store-impersonation";
import type { useStoreDemoLink } from "@/hooks/use-store-demo-link";
import type { AdminStoreSummary } from "@/lib/types/admin";

export interface StoreDialogHostProps {
  selectedStore: AdminStoreSummary | null;
  suspend: { isOpen: boolean; onOpenChange: (open: boolean) => void; onConfirm: (reason: string) => void; isPending: boolean };
  trial: { isOpen: boolean; onOpenChange: (open: boolean) => void; onConfirm: (plan: string, duration?: string, endDate?: string) => void; isPending: boolean };
  activatePlan: { isOpen: boolean; onOpenChange: (open: boolean) => void; onConfirm: ComponentProps<typeof SharedActivatePlanDialog>["onConfirm"]; isPending: boolean };
  endTrial?: { isOpen: boolean; onOpenChange: (open: boolean) => void; onEnded: () => void };
  billing: { isOpen: boolean; onOpenChange: (open: boolean) => void };
  relinkCode: { isOpen: boolean; onOpenChange: (open: boolean) => void };
  deletion: ReturnType<typeof useStoreDeletionActions>;
  impersonation: ReturnType<typeof useStoreImpersonation>;
  demoLink: ReturnType<typeof useStoreDemoLink>;
}

export function StoreDialogHost({
  selectedStore,
  suspend,
  trial,
  activatePlan,
  endTrial,
  billing,
  relinkCode,
  deletion,
  impersonation,
  demoLink,
}: StoreDialogHostProps) {
  return (
    <>
      <SuspendStoreDialog
        isOpen={suspend.isOpen}
        onOpenChange={suspend.onOpenChange}
        selectedStore={selectedStore}
        handleSuspend={suspend.onConfirm}
        isPending={suspend.isPending}
      />

      <SharedGrantTrialDialog
        open={trial.isOpen}
        onOpenChange={trial.onOpenChange}
        targetName={selectedStore?.name}
        onConfirm={trial.onConfirm}
        isPending={trial.isPending}
      />

      <SharedActivatePlanDialog
        open={activatePlan.isOpen}
        onOpenChange={activatePlan.onOpenChange}
        targetName={selectedStore?.name}
        target={selectedStore ? { kind: "stores", id: selectedStore.id } : null}
        onConfirm={activatePlan.onConfirm}
        isPending={activatePlan.isPending}
      />

      {endTrial && (
        <EndTrialDialog
          open={endTrial.isOpen}
          onOpenChange={endTrial.onOpenChange}
          target={selectedStore ? { kind: "stores", id: selectedStore.id } : null}
          targetName={selectedStore?.name}
          onEnded={endTrial.onEnded}
        />
      )}

      <ArchiveStoreDialog
        store={deletion.archiveTarget}
        onOpenChange={(open) => {
          if (!open) deletion.closeArchive();
        }}
        onConfirm={deletion.confirmArchive}
        isPending={deletion.isArchiving}
      />

      <PurgeStoreDialog
        store={deletion.purgeTarget}
        onOpenChange={(open) => {
          if (!open) deletion.closePurge();
        }}
        onConfirm={deletion.confirmPurge}
        isPending={deletion.isPurging}
      />

      <BillingHistoryDialog
        isOpen={billing.isOpen}
        onOpenChange={billing.onOpenChange}
        selectedStore={selectedStore}
      />

      <StoreRelinkCodeDialog
        isOpen={relinkCode.isOpen}
        onOpenChange={relinkCode.onOpenChange}
        store={selectedStore}
      />

      <ConfirmDialog
        open={impersonation.impersonateTarget !== null}
        onOpenChange={(open) => {
          if (!open) impersonation.clearImpersonateTarget();
        }}
        title="Start impersonation session?"
        description={
          impersonation.impersonateTarget
            ? `You will be signed into the app as ${impersonation.impersonateTarget.owner} (${impersonation.impersonateTarget.email}), the owner of ${impersonation.impersonateTarget.name}. Every action you take will be recorded against that account until you return to the admin panel.`
            : ""
        }
        confirmLabel="Impersonate"
        onConfirm={() => {
          if (impersonation.impersonateTarget) {
            impersonation.startImpersonation(impersonation.impersonateTarget);
          }
        }}
      />

      <ConfirmDialog
        open={impersonation.environmentChallenge !== null}
        onOpenChange={(open) => {
          if (!open) impersonation.dismissEnvironmentChallenge();
        }}
        title="Send a handoff code to production?"
        description={impersonation.environmentChallenge?.message ?? ""}
        confirmLabel="Continue anyway"
        onConfirm={impersonation.confirmEnvironmentChallenge}
      />

      <ConfirmDialog
        open={demoLink.regenerateTarget !== null}
        onOpenChange={(open) => {
          if (!open) demoLink.clearRegenerateTarget();
        }}
        title="Regenerate the demo link?"
        description={
          demoLink.regenerateTarget
            ? `Every link already shared for ${demoLink.regenerateTarget.name} stops working. The new link is copied to your clipboard.`
            : ""
        }
        confirmLabel="Regenerate"
        variant="destructive"
        onConfirm={demoLink.confirmRegenerate}
      />

      <DemoSlugDialog
        store={demoLink.slugTarget}
        isPending={demoLink.slugPending}
        onOpenChange={(open) => {
          if (!open) demoLink.clearSlugTarget();
        }}
        onSave={demoLink.saveSlug}
      />
    </>
  );
}

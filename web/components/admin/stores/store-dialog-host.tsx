"use client";

import { SuspendStoreDialog, BillingHistoryDialog } from "@/components/admin/stores/store-dialogs";
import { ArchiveStoreDialog } from "@/components/admin/stores/store-delete-dialogs";
import { DeleteStoreDialog } from "@/components/admin/stores/delete-store-dialog";
import { ChangePlanDialog } from "@/components/admin/stores/change-plan-dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { HelpSignInDialog } from "@/components/admin/stores/help-sign-in-dialog";
import { EndTrialDialog } from "@/components/admin/end-trial-dialog";
import { DemoSlugDialog } from "@/components/admin/stores/demo-slug-dialog";
import type { useStoreDeletionActions } from "@/hooks/use-store-deletion-actions";
import type { useStoreImpersonation } from "@/hooks/use-store-impersonation";
import type { useDemoSlug } from "@/hooks/use-demo-slug";
import type { AdminStoreSummary } from "@/lib/types/admin";

export interface StoreDialogHostProps {
  selectedStore: AdminStoreSummary | null;
  suspend: { isOpen: boolean; onOpenChange: (open: boolean) => void; onConfirm: (reason: string) => void; isPending: boolean };
  changePlan: { isOpen: boolean; onOpenChange: (open: boolean) => void; onChanged: () => void };
  endTrial?: { isOpen: boolean; onOpenChange: (open: boolean) => void; onEnded: () => void };
  billing: { isOpen: boolean; onOpenChange: (open: boolean) => void };
  helpSignIn: { isOpen: boolean; onOpenChange: (open: boolean) => void };
  deletion: ReturnType<typeof useStoreDeletionActions>;
  impersonation: ReturnType<typeof useStoreImpersonation>;
  demoSlug?: ReturnType<typeof useDemoSlug>;
}

export function StoreDialogHost({
  selectedStore,
  suspend,
  changePlan,
  endTrial,
  billing,
  helpSignIn,
  deletion,
  impersonation,
  demoSlug,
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

      <ChangePlanDialog
        store={selectedStore}
        isOpen={changePlan.isOpen}
        onOpenChange={changePlan.onOpenChange}
        onChanged={changePlan.onChanged}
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

      <DeleteStoreDialog
        store={deletion.purgeTarget}
        onOpenChange={(open) => {
          if (!open) deletion.closePurge();
        }}
        onConfirm={deletion.confirmPurge}
        onArchiveInstead={(store) => {
          deletion.closePurge();
          deletion.handleArchive(store);
        }}
        isPending={deletion.isPurging}
      />

      <BillingHistoryDialog
        isOpen={billing.isOpen}
        onOpenChange={billing.onOpenChange}
        selectedStore={selectedStore}
      />

      <HelpSignInDialog
        isOpen={helpSignIn.isOpen}
        onOpenChange={helpSignIn.onOpenChange}
        store={selectedStore}
      />

      <ConfirmDialog
        open={impersonation.impersonateTarget !== null}
        onOpenChange={(open) => {
          if (!open) impersonation.clearImpersonateTarget();
        }}
        title={`Use the app as ${impersonation.impersonateTarget?.name ?? "this store"}?`}
        description={
          impersonation.impersonateTarget
            ? `You will be signed into the app as ${impersonation.impersonateTarget.owner}${impersonation.impersonateTarget.email ? ` (${impersonation.impersonateTarget.email})` : ""}, the owner of ${impersonation.impersonateTarget.name}. Every action you take will be recorded against that account until you return to the admin panel. Your name goes in the activity log.`
            : ""
        }
        confirmLabel="Use as this store"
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

      {demoSlug && (
        <DemoSlugDialog
          store={demoSlug.slugTarget}
          isPending={demoSlug.slugPending}
          onOpenChange={(open) => {
            if (!open) demoSlug.clearSlugTarget();
          }}
          onSave={demoSlug.saveSlug}
        />
      )}
    </>
  );
}

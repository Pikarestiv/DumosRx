"use client";

import { useState } from "react";
import { toast } from "sonner";
import {
  useSuspendStoreMutation,
  useUnsuspendStoreMutation,
  useMarkStoreDemoMutation,
  useUnmarkStoreDemoMutation,
} from "@/lib/api/admin-hooks";
import { useStoreDeletionActions } from "@/hooks/use-store-deletion-actions";
import { useStoreImpersonation } from "@/hooks/use-store-impersonation";
import { useDemoSlug } from "@/hooks/use-demo-slug";
import type { StoreRowActionHandlers } from "@/hooks/use-store-menu-items";
import type { StoreDialogHostProps } from "@/components/admin/stores/store-dialog-host";
import type { AdminStoreSummary } from "@/lib/types/admin";

export interface StoreActions {
  handlers: StoreRowActionHandlers;
  pendingStoreId: string | null;
  dialogHost: StoreDialogHostProps;
}

export function useStoreActions(onChanged: () => void, onPurged?: () => void): StoreActions {
  const [selectedStore, setSelectedStore] = useState<AdminStoreSummary | null>(null);
  const [isSuspendDialogOpen, setIsSuspendDialogOpen] = useState(false);
  const [isChangePlanOpen, setIsChangePlanOpen] = useState(false);
  const [isBillingDialogOpen, setIsBillingDialogOpen] = useState(false);
  const [isHelpSignInOpen, setIsHelpSignInOpen] = useState(false);
  const [isEndTrialOpen, setIsEndTrialOpen] = useState(false);

  const suspendMutation = useSuspendStoreMutation();
  const unsuspendMutation = useUnsuspendStoreMutation();
  const markDemoMutation = useMarkStoreDemoMutation();
  const unmarkDemoMutation = useUnmarkStoreDemoMutation();

  const deletion = useStoreDeletionActions(onChanged, onPurged);
  const impersonation = useStoreImpersonation();
  const demoSlug = useDemoSlug();

  const pendingStoreId =
    (unsuspendMutation.isPending ? unsuspendMutation.variables : undefined) ??
    (markDemoMutation.isPending ? markDemoMutation.variables : undefined) ??
    (unmarkDemoMutation.isPending ? unmarkDemoMutation.variables : undefined) ??
    null;

  const handleSuspend = (reason: string) => {
    if (!selectedStore) return;

    suspendMutation.mutate(
      { id: selectedStore.id, reason },
      {
        onSuccess: () => {
          toast.success("Account Suspended", {
            description: `${selectedStore.name} has been suspended successfully.`,
          });
          setIsSuspendDialogOpen(false);
          setSelectedStore(null);
          onChanged();
        },
        onError: (err) => {
          toast.error("Action Failed", {
            description: err.message || "Failed to suspend store.",
          });
        },
      },
    );
  };

  const handleUnsuspend = (store: AdminStoreSummary) => {
    if (unsuspendMutation.isPending) return;

    unsuspendMutation.mutate(store.id, {
      onSuccess: () => {
        toast.success("Account Re-activated", {
          description: `${store.name} has been re-activated successfully.`,
        });
        onChanged();
      },
      onError: (err) => {
        toast.error("Action Failed", {
          description: err.message || "Failed to unsuspend store.",
        });
      },
    });
  };

  const handleToggleDemo = (store: AdminStoreSummary) => {
    const mutation = store.is_demo ? unmarkDemoMutation : markDemoMutation;
    if (mutation.isPending) return;

    mutation.mutate(store.id, {
      onSuccess: () => {
        toast.success(store.is_demo ? "No longer a test store" : "Marked as a test store", {
          description: `${store.name} ${store.is_demo ? "is no longer" : "is now"} a test store.`,
        });
        onChanged();
      },
      onError: (err) => {
        toast.error("Action Failed", {
          description: err.message || "Failed to update demo flag.",
        });
      },
    });
  };

  const handleViewBilling = (store: AdminStoreSummary) => {
    setSelectedStore(store);
    setIsBillingDialogOpen(true);
  };

  const handleOpenChangePlan = (store: AdminStoreSummary) => {
    setSelectedStore(store);
    setIsChangePlanOpen(true);
  };

  const handleOpenEndTrial = (store: AdminStoreSummary) => {
    setSelectedStore(store);
    setIsEndTrialOpen(true);
  };

  const handleOpenSuspend = (store: AdminStoreSummary) => {
    setSelectedStore(store);
    setIsSuspendDialogOpen(true);
  };

  const handleOpenHelpSignIn = (store: AdminStoreSummary) => {
    setSelectedStore(store);
    setIsHelpSignInOpen(true);
  };

  return {
    handlers: {
      handleImpersonate: impersonation.handleImpersonate,
      handleViewBilling,
      handleOpenHelpSignIn,
      handleOpenSuspend,
      handleOpenChangePlan,
      handleOpenEndTrial,
      handleSetDemoSlug: demoSlug.requestSlug,
      handleUnsuspend,
      handleToggleDemo,
      handleArchive: deletion.handleArchive,
      handleRestore: deletion.handleRestore,
      handlePurge: deletion.handlePurge,
    },
    pendingStoreId,
    dialogHost: {
      selectedStore,
      suspend: {
        isOpen: isSuspendDialogOpen,
        onOpenChange: setIsSuspendDialogOpen,
        onConfirm: handleSuspend,
        isPending: suspendMutation.isPending,
      },
      changePlan: { isOpen: isChangePlanOpen, onOpenChange: setIsChangePlanOpen, onChanged },
      endTrial: { isOpen: isEndTrialOpen, onOpenChange: setIsEndTrialOpen, onEnded: onChanged },
      billing: { isOpen: isBillingDialogOpen, onOpenChange: setIsBillingDialogOpen },
      helpSignIn: { isOpen: isHelpSignInOpen, onOpenChange: setIsHelpSignInOpen },
      deletion,
      impersonation,
      demoSlug,
    },
  };
}

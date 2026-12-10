"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Lock, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { Button } from "@/components/ui/button";
import { SettingsCard, WRAP_ROW, WRAP_ROW_TEXT } from "@/components/settings/shared/settings-card";
import { useAuth } from "@/lib/context/auth-context";
import { isAccountOwnerRole } from "@/lib/constants/settings-tabs";
import { useFeatureGate } from "@/lib/hooks/use-feature-gate";
import { useBillingLink } from "@/lib/hooks/use-billing-link";
import { useStore } from "@/lib/context/store-context";
import { apiClient } from "@/lib/api/client";
import type { FleetStore } from "@/lib/types/store";
import { FleetList } from "./fleet-list";
import { FleetFormDialog } from "./fleet-form-dialog";
import { FleetDeleteDialog } from "./fleet-delete-dialog";

export function MultiStoreCard() {
  const { canManageMultiStore, getUpgradeMessage } = useFeatureGate();
  const { activeStoreId, switchStore } = useStore();
  const { user } = useAuth();
  const router = useRouter();
  const isOwner = isAccountOwnerRole(user?.role);
  const plans = useBillingLink("See plans");
  const canSwitchBranch = !user?.store_id;
  const queryClient = useQueryClient();
  const [stores, setStores] = useState<FleetStore[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [storeToEdit, setStoreToEdit] = useState<FleetStore | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);

  const fetchStores = () =>
    apiClient
      .getStores()
      .then(setStores)
      .catch((error: unknown) => {
        toast.error(
          error instanceof Error ? error.message : "Couldn't load your branches",
        );
      })
      .finally(() => setIsLoading(false));

  const loadStores = () => {
    setIsLoading(true);
    void fetchStores();
  };

  // Fleet writes go straight to the cloud API and never touch local SQLite, so React Query's own store caches never learn a…
  // Rationale: docs/CLIENT_COMMENTS.md#line-components-settings-store-multi-store-card-tsx-L54
  const invalidateStoreCaches = () => {
    // Prefix-matches every cached variant of these queries regardless of which store/user args they were fetched with (a plain…
    // Rationale: docs/CLIENT_COMMENTS.md#line-components-settings-store-multi-store-card-tsx-L61
    void queryClient.invalidateQueries({ queryKey: queryKeys.stores.all().queryKey.slice(0, 1) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.stores.profile().queryKey.slice(0, 1) });
  };

  const handleMutationSuccess = () => {
    loadStores();
    invalidateStoreCaches();
  };

  useEffect(() => {
    if (canManageMultiStore) {
      void fetchStores();
    }
  }, [canManageMultiStore]);

  const openSettingsFor = (store: FleetStore) => {
    if (store.id !== activeStoreId) switchStore(store.id);
    router.push("/settings/business-info");
  };

  return (
    <>
      {canManageMultiStore ? (
        <SettingsCard
          title="Your branches"
          description="Each one has its own business type, receipts and checkout rules."
          action={
            isOwner && (
              <Button
                onClick={() => {
                  setStoreToEdit(null);
                  setIsFormOpen(true);
                }}
              >
                <Plus className="h-4 w-4" />
                Add branch
              </Button>
            )
          }
        >
          <FleetList
            stores={stores}
            isLoading={isLoading}
            activeStoreId={activeStoreId}
            onEdit={(store) => {
              setStoreToEdit(store);
              setIsFormOpen(true);
            }}
            onDelete={(id, name) => setDeleteTarget({ id, name })}
            onOpenSettings={canSwitchBranch ? openSettingsFor : undefined}
          />
          {canSwitchBranch && (
            <p className="bg-slate-50/70 px-5 py-3 text-sm text-muted-foreground sm:px-6 dark:bg-slate-950/30">
              &ldquo;Open settings&rdquo; switches this device to that branch, so the This branch settings edit it. Rename and Delete are in the ⋯ menu.
            </p>
          )}
        </SettingsCard>
      ) : (
        <SettingsCard title="Your branches" description="Run more than one branch under the same account.">
          <div className={`${WRAP_ROW} gap-4 px-5 py-5 sm:px-6`}>
            <p className={`${WRAP_ROW_TEXT} max-w-md text-sm text-muted-foreground`}>
              {getUpgradeMessage("multi_store", "Running more than one branch is available on higher plans.")}
            </p>
            <Button asChild>
              <Link href={plans.href}>
                <Lock className="h-4 w-4" />
                {plans.label}
              </Link>
            </Button>
          </div>
        </SettingsCard>
      )}

      <FleetFormDialog
        isOpen={isFormOpen}
        onOpenChange={setIsFormOpen}
        storeToEdit={storeToEdit}
        activeStoreId={activeStoreId}
        onSuccess={handleMutationSuccess}
      />
      <FleetDeleteDialog
        target={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onSuccess={handleMutationSuccess}
      />
    </>
  );
}

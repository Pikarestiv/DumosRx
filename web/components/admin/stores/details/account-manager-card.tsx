"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  useAccountManagerCandidates,
  useUpdateAccountManagerMutation,
} from "@/lib/api/admin-hooks-stores";
import { Label } from "@/components/ui/label";
import { checkIsSuperAdmin, useAdminAuthStore } from "@/lib/store/use-admin-auth-store";
import { SectionCard } from "./store-page-primitives";
import type { AdminStoreDetail } from "@/lib/types/admin";

const UNASSIGNED = "__unassigned__";

const DESCRIPTION = "The person on your team who handles this store.";

function currentManagerLine(store: AdminStoreDetail): string {
  if (!store.account_manager) return "Nobody yet.";
  return store.account_manager_is_explicit ? store.account_manager.name : `${store.account_manager.name}, through their referral or the default`;
}

export function AccountManagerCard({ store }: { store: AdminStoreDetail }) {
  const isSuperAdmin = checkIsSuperAdmin(useAdminAuthStore((state) => state.user?.role));
  if (!isSuperAdmin) {
    return (
      <SectionCard title="Looked after by" description={DESCRIPTION}>
        <p className="px-5 py-4 font-medium text-slate-900 sm:px-6 dark:text-slate-100">{currentManagerLine(store)}</p>
      </SectionCard>
    );
  }
  return <AccountManagerPicker store={store} />;
}

function AccountManagerPicker({ store }: { store: AdminStoreDetail }) {
  const { data: candidatesData } = useAccountManagerCandidates();
  const updateAccountManager = useUpdateAccountManagerMutation();

  const resolvedManagerId =
    store.account_manager_is_explicit && store.account_manager
      ? store.account_manager.id
      : UNASSIGNED;

  const [managerId, setManagerId] = useState<string>(resolvedManagerId);
  const [prevResolvedManagerId, setPrevResolvedManagerId] = useState(resolvedManagerId);

  if (resolvedManagerId !== prevResolvedManagerId) {
    setPrevResolvedManagerId(resolvedManagerId);
    setManagerId(resolvedManagerId);
  }

  const candidates = candidatesData?.data ?? [];

  const handleSave = () => {
    updateAccountManager.mutate(
      {
        storeId: store.id,
        accountManagerId: managerId === UNASSIGNED ? null : managerId,
      },
      {
        onSuccess: () =>
          toast.success("Account manager updated", {
            description: `${store.name}'s account manager was reassigned.`,
          }),
        onError: () =>
          toast.error("Failed to update the account manager. Please try again."),
      },
    );
  };

  return (
    <SectionCard title="Looked after by" description={DESCRIPTION}>
      <div className="min-w-0 space-y-3 px-5 py-5 sm:px-6">
        <p className="text-sm text-slate-500 dark:text-slate-400">Now: {currentManagerLine(store)}</p>
        <Label htmlFor={`account-manager-${store.id}`} className="font-semibold">
          Team member
        </Label>
        <Select value={managerId} onValueChange={setManagerId}>
          <SelectTrigger id={`account-manager-${store.id}`} className="h-11 w-full rounded-xl">
            <SelectValue placeholder="Use their referral or the default">
              {managerId === UNASSIGNED
                ? "Use their referral or the default"
                : (candidates.find((c) => c.id === managerId)?.name ?? "Use their referral or the default")}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={UNASSIGNED}>Use their referral or the default</SelectItem>
            {candidates.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name} ({c.role}) - {c.email}
                {c.phone ? ` - ${c.phone}` : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button variant="outline" className="h-11 rounded-xl font-semibold dark:border-slate-800" onClick={handleSave} disabled={updateAccountManager.isPending}>
          {updateAccountManager.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
          Save
        </Button>
      </div>
    </SectionCard>
  );
}

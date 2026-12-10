"use client";

import { useState } from "react";
import { Monitor } from "lucide-react";
import { toast } from "sonner";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { SettingsCard } from "@/components/settings/shared/settings-card";
import { useSessions, useRevokeSessionMutation, useRevokeAllSessionsMutation } from "@/lib/hooks/use-sessions";
import { useAuth } from "@/lib/context/auth-context";
import { useStore } from "@/lib/context/store-context";
import { getDeviceId } from "@/lib/utils/device-id";
import { RelinkCodeDialog } from "./relink-code-dialog";
import { DeviceRow, deviceName } from "./device-row";
import { RenameDeviceDialog } from "./rename-device-dialog";

export function SessionsList() {
  const { data: sessions = [], isLoading, isError } = useSessions();
  const { user } = useAuth();
  const { storeProfile } = useStore();
  const revokeSession = useRevokeSessionMutation();
  const revokeAll = useRevokeAllSessionsMutation();
  const [confirmSignOutAll, setConfirmSignOutAll] = useState(false);
  const [renameTarget, setRenameTarget] = useState<{ id: string; name: string } | null>(null);
  const isOwner = user?.role === "store_owner";

  const signOut = async (id: string) => {
    try {
      await revokeSession.mutateAsync(id);
      toast.success("Device signed out");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't sign that device out");
    }
  };

  const signOutOthers = async () => {
    try {
      await revokeAll.mutateAsync();
      toast.success("Other devices signed out");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't sign the other devices out");
    }
  };

  return (
    <SettingsCard
      title="Devices"
      description="Signed in to your account, and the branch each one works as."
      action={<RelinkCodeDialog />}
    >
      {isLoading &&
        Array.from({ length: 2 }).map((_, i) => (
          <div key={i} className="flex items-center gap-4 px-5 py-4 sm:px-6">
            <Skeleton className="h-11 w-11 rounded-xl" />
            <div className="space-y-1.5">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-3 w-56" />
            </div>
          </div>
        ))}
      {isError && (
        <p className="px-5 py-6 text-center text-sm text-destructive">
          Couldn&apos;t load your devices. Check your connection and try again.
        </p>
      )}
      {!isLoading && !isError && sessions.length === 0 && <EmptyState icon={Monitor} title="No signed-in devices" />}
      {!isLoading &&
        sessions.map((session) => (
          <DeviceRow
            key={session.id}
            session={session}
            deviceId={(session.is_current ? getDeviceId() : null) || session.device_id}
            branchName={session.is_current ? storeProfile?.name : session.store_name}
            canRename={isOwner && !!session.store_id}
            onRename={() => setRenameTarget({ id: session.id, name: deviceName(session) })}
            onSignOut={() => void signOut(session.id)}
          />
        ))}
      {sessions.length > 1 && (
        <div className="flex justify-end bg-slate-50/70 px-5 py-3 sm:px-6 dark:bg-slate-950/30">
          <button
            type="button"
            onClick={() => setConfirmSignOutAll(true)}
            disabled={revokeAll.isPending}
            className="text-sm font-medium underline underline-offset-4 hover:text-primary disabled:opacity-50"
          >
            Sign out all other devices
          </button>
        </div>
      )}
      <ConfirmDialog
        open={confirmSignOutAll}
        onOpenChange={setConfirmSignOutAll}
        title="Sign out all other devices?"
        description="Every device except this one is signed out straight away and has to sign in again."
        confirmLabel="Sign out others"
        onConfirm={() => {
          setConfirmSignOutAll(false);
          void signOutOthers();
        }}
      />
      <RenameDeviceDialog target={renameTarget} onClose={() => setRenameTarget(null)} />
    </SettingsCard>
  );
}

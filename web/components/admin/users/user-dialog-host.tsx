import { toast } from "sonner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { HelpSignInDialog } from "@/components/admin/stores/help-sign-in-dialog";
import { StoreLoadDialog } from "@/components/admin/stores/store-load-dialog";
import { useStoreSummary } from "@/hooks/use-store-summary";
import { firstName, isTeamMember, ownerStoreId, type UserDialog } from "@/hooks/use-user-menu-items";
import { useDeactivateUserMutation, useNotifyUserMutation, useReactivateUserMutation, useResetUserPasswordMutation } from "@/lib/api/admin-hooks-users";
import { MOBILE_SHEET_DIALOG } from "@/lib/admin/mobile-sheet-dialog";
import type { AdminUser } from "@/lib/types/admin";
import { ResetPasswordDialog } from "./reset-password-dialog";
import { SendNotificationDialog } from "./send-notification-dialog";

export interface UserDialogTarget {
  user: AdminUser;
  dialog: UserDialog;
}

interface ConfirmCopy {
  title: string;
  description: string;
  confirmLabel: string;
  done: string;
}

export function signInCopy(user: AdminUser, turningOff: boolean): ConfirmCopy {
  const first = firstName(user);
  if (isTeamMember(user)) {
    return turningOff
      ? { title: `Remove ${user.name} from your team?`, description: `${user.name} can't open the admin until you add them back. Their stores keep their account manager.`, confirmLabel: "Remove from team", done: `${user.name} is off your team` }
      : { title: `Add ${user.name} back to your team?`, description: `${first} can open the admin again, with the role they had.`, confirmLabel: "Add back", done: `${user.name} is back on your team` };
  }
  return turningOff
    ? {
        title: `Turn off ${first}'s sign-in?`,
        description: `Stops ${first} signing in. Tills set up with ${first}'s account stop syncing and lock until you turn it back on. Staff on their own sign-in keep working.`,
        confirmLabel: "Turn off sign-in",
        done: `${first} can't sign in now`,
      }
    : { title: `Turn ${first}'s sign-in back on?`, description: `${first} can sign in again, and tills set up with ${first}'s account start syncing.`, confirmLabel: "Turn sign-in back on", done: `${first} can sign in again` };
}

export function UserDialogHost({ target, onClose }: { target: UserDialogTarget | null; onClose: () => void }) {
  const user = target?.user ?? null;
  const dialog = target?.dialog ?? null;
  const store = useStoreSummary(dialog === "sign-in" && user ? ownerStoreId(user) : null);
  const notify = useNotifyUserMutation();
  const reset = useResetUserPasswordMutation();
  const deactivate = useDeactivateUserMutation();
  const reactivate = useReactivateUserMutation();
  const turningOff = dialog === "turn-off";
  const copy = user && (dialog === "turn-off" || dialog === "turn-on") ? signInCopy(user, turningOff) : null;
  const closeWhenShut = (open: boolean) => !open && onClose();

  const changeSignIn = () => {
    if (!user || !copy) return;
    (turningOff ? deactivate : reactivate).mutate(user.id, {
      onSuccess: () => toast.success(copy.done),
      onError: (error) => toast.error(error.message || "That didn't work. Try again."),
    });
  };

  return (
    <>
      <SendNotificationDialog isOpen={dialog === "notify"} onOpenChange={closeWhenShut} selectedUser={user} setSelectedUser={() => onClose()} notifyMutation={notify} />
      <ResetPasswordDialog isOpen={dialog === "reset"} onOpenChange={closeWhenShut} selectedUser={user} setSelectedUser={() => onClose()} resetPasswordMutation={reset} />
      <StoreLoadDialog open={dialog === "sign-in" && !store.summary} title="Help them sign in" isError={store.isError} onRetry={store.retry} onOpenChange={closeWhenShut} />
      <HelpSignInDialog store={store.summary} isOpen={dialog === "sign-in" && store.summary !== null} onOpenChange={closeWhenShut} preset="link" />
      <ConfirmDialog
        open={copy !== null}
        onOpenChange={closeWhenShut}
        title={copy?.title ?? ""}
        description={copy?.description ?? ""}
        confirmLabel={copy?.confirmLabel}
        variant={turningOff ? "destructive" : "default"}
        className={MOBILE_SHEET_DIALOG}
        onConfirm={changeSignIn}
      />
    </>
  );
}

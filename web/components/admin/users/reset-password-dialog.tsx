import { Lock } from "lucide-react";
import { toast } from "sonner";
import { BaseDialogProps } from "./dialog-types";
import { UserActionConfirmDialog } from "./user-action-confirm-dialog";
import type { useResetUserPasswordMutation } from "@/lib/api/admin-hooks";
import type { AdminUser } from "@/lib/types/admin";

function recipientLabel(user: AdminUser | null): string {
  if (user?.is_store_owner) return "the owner";
  if (user?.store_id) return "this staff member";
  return "them";
}

export function ResetPasswordDialog({
  isOpen,
  onOpenChange,
  selectedUser,
  setSelectedUser,
  resetPasswordMutation,
}: BaseDialogProps & { resetPasswordMutation: ReturnType<typeof useResetUserPasswordMutation> }) {
  const handlePasswordReset = () => {
    if (!selectedUser || resetPasswordMutation.isPending) return;
    resetPasswordMutation.mutate({ id: selectedUser.id }, {
      onSuccess: (res) => {
        const sentTo = res?.email || selectedUser.email;
        toast.success(sentTo ? `Reset link sent to ${sentTo}` : "Reset link sent");
        onOpenChange(false);
        setSelectedUser(null);
      },
      onError: (err) => {
        toast.error("Action Failed", {
          description: err.message || "Failed to send the reset link",
        });
      },
    });
  };

  return (
    <UserActionConfirmDialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      icon={Lock}
      tone="amber"
      title="New password"
      description={
        <>
          Sends {recipientLabel(selectedUser)} a link to choose a new one. It goes to{" "}
          <span className="font-bold text-slate-900 dark:text-white">
            {selectedUser?.email}
          </span>{" "}
          and expires in 60 minutes. Their current password keeps working until
          they use the link. If the login may be compromised, also turn off their
          sign-in with Deactivate Account.
        </>
      }
      confirmLabel="Send reset link"
      isPending={resetPasswordMutation.isPending}
      onConfirm={handlePasswordReset}
    />
  );
}

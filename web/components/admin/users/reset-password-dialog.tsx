import { Lock } from "lucide-react";
import { toast } from "sonner";
import { BaseDialogProps } from "./dialog-types";
import { UserActionConfirmDialog } from "./user-action-confirm-dialog";
import type { useResetUserPasswordMutation } from "@/lib/api/admin-hooks";

export function ResetPasswordDialog({
  isOpen,
  onOpenChange,
  selectedUser,
  setSelectedUser,
  resetPasswordMutation,
}: BaseDialogProps & { resetPasswordMutation: ReturnType<typeof useResetUserPasswordMutation> }) {
  const handlePasswordReset = () => {
    if (!selectedUser) return;
    resetPasswordMutation.mutate(selectedUser.id, {
      onSuccess: (res) => {
        toast.success(`Reset link sent to ${res.email ?? selectedUser.email}`);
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
          Sends the owner a link to choose a new one. It goes to{" "}
          <span className="font-bold text-slate-900 dark:text-white">
            {selectedUser?.email}
          </span>{" "}
          and expires in 60 minutes. Their current password keeps working until
          they use it.
        </>
      }
      confirmLabel="Send reset link"
      isPending={resetPasswordMutation.isPending}
      onConfirm={handlePasswordReset}
    />
  );
}

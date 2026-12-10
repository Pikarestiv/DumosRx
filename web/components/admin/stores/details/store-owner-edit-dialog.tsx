"use client";

import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { UserProfileEditForm } from "@/components/admin/users/user-profile-edit-form";
import { useUpdateUserProfileMutation } from "@/lib/api/admin-hooks-users";
import type { AdminStoreDetailOwner, AdminUserProfileUpdate } from "@/lib/types/admin";

function splitOwnerName(owner: AdminStoreDetailOwner): { first: string; last: string } {
  const parts = owner.name.trim().split(/\s+/).filter(Boolean);
  return {
    first: owner.first_name ?? parts[0] ?? "",
    last: owner.last_name ?? parts.slice(1).join(" "),
  };
}

export function StoreOwnerEditDialog({
  owner,
  open,
  onOpenChange,
}: {
  owner: AdminStoreDetailOwner;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const updateMutation = useUpdateUserProfileMutation();
  const { first, last } = splitOwnerName(owner);

  const handleSave = async (payload: AdminUserProfileUpdate) => {
    if (Object.keys(payload).length === 0) {
      onOpenChange(false);
      return;
    }

    try {
      await updateMutation.mutateAsync({ id: owner.id, payload });
      toast.success("Owner account updated");
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to update owner account");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl p-0 overflow-hidden">
        <DialogHeader className="px-8 pt-6 pb-0">
          <DialogTitle>Edit Owner Account</DialogTitle>
          <DialogDescription>
            Update contact details for {owner.name}.
          </DialogDescription>
        </DialogHeader>
        <UserProfileEditForm
          key={`${open}:${owner.id}:${owner.email}:${owner.phone ?? ""}`}
          user={{
            first_name: first,
            last_name: last,
            phone: owner.phone,
            email: owner.email,
            role_slug: owner.role,
          }}
          showRoleField={false}
          onCancel={() => onOpenChange(false)}
          onSave={(payload) => void handleSave(payload)}
          isPending={updateMutation.isPending}
        />
      </DialogContent>
    </Dialog>
  );
}

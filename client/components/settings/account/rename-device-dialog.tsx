"use client";

import { useState } from "react";
import { toast } from "sonner";
import { ResponsiveModal } from "@/components/ui/responsive-modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useRenameSessionMutation } from "@/lib/hooks/use-sessions";

interface RenameDeviceDialogProps {
  target: { id: string; name: string } | null;
  onClose: () => void;
}

export function RenameDeviceDialog({ target, onClose }: RenameDeviceDialogProps) {
  const rename = useRenameSessionMutation();
  const [name, setName] = useState("");
  const [openedFor, setOpenedFor] = useState<string | null>(null);

  if (target && openedFor !== target.id) {
    setOpenedFor(target.id);
    setName(target.name);
  }

  const save = async () => {
    if (!target) return;
    try {
      await rename.mutateAsync({ id: target.id, name: name.trim() });
      toast.success("Device renamed");
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't rename this device");
    }
  };

  return (
    <ResponsiveModal
      open={target !== null}
      onOpenChange={(open) => !open && onClose()}
      title="Rename device"
      description="Pick a name your team will recognise, like Front counter."
      className="sm:max-w-md"
      footer={
        <div className="flex justify-end gap-2 pb-4 sm:pb-0">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={() => void save()} disabled={rename.isPending}>Save changes</Button>
        </div>
      }
    >
      <div className="grid gap-2 py-2">
        <Label htmlFor="device-name">Device name</Label>
        <Input id="device-name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
      </div>
    </ResponsiveModal>
  );
}

"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Copy, MoreVertical, Pencil, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useSetDeviceNicknameMutation } from "@/lib/api/admin-hooks-sync";
import { useAskDevicesToReport } from "@/hooks/use-ask-devices-to-report";
import { ADMIN_ROW_MENU_PLACEMENT } from "@/lib/admin/row-menu-placement";
import { MOBILE_SHEET_DIALOG } from "@/lib/admin/mobile-sheet-dialog";
import { cn } from "@/lib/utils";
import { deviceName } from "@/lib/admin/sync-device-cells";
import { copyToClipboard } from "@/lib/admin/sync-copy-error";
import type { SyncDeviceRow } from "@/lib/types/admin-sync-devices";

const ITEM = "min-h-11 cursor-pointer gap-3 rounded-xl px-3 font-medium";

function RenameDialog({ storeId, device, open, onOpenChange }: { storeId: string; device: SyncDeviceRow; open: boolean; onOpenChange: (open: boolean) => void }) {
  const rename = useSetDeviceNicknameMutation(storeId);
  const [nickname, setNickname] = useState(device.device_nickname ?? "");

  const save = () =>
    rename.mutate(
      { deviceId: device.device_id, nickname },
      {
        onSuccess: () => {
          onOpenChange(false);
          toast.success(nickname.trim() ? `Device named "${nickname.trim()}"` : "Device name cleared");
        },
        onError: () => toast.error("Could not rename that device"),
      },
    );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn("bg-background/95 backdrop-blur-sm border shadow-sm", MOBILE_SHEET_DIALOG)}>
        <DialogHeader>
          <DialogTitle>Name this device</DialogTitle>
          <DialogDescription>
            {`Shown wherever ${device.device_id} appears in admin. Leave it blank to go back to the device's own reported name.`}
          </DialogDescription>
        </DialogHeader>
        <Input
          aria-label="Device name"
          value={nickname}
          maxLength={60}
          placeholder={device.device_label ?? "e.g. Front counter till"}
          onChange={(event) => setNickname(event.target.value)}
          onKeyDown={(event) => event.key === "Enter" && !rename.isPending && save()}
        />
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={save} disabled={rename.isPending}>
            {rename.isPending ? "Saving…" : "Save name"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function SyncDeviceMenu({ storeId, device }: { storeId: string; device: SyncDeviceRow }) {
  const [naming, setNaming] = useState(false);
  const { ask, pending } = useAskDevicesToReport(storeId);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="h-11 w-11 md:h-9 md:w-9" aria-label={`Actions for ${deviceName(device)}`}>
            <MoreVertical className="h-4 w-4 text-slate-400" aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          {...ADMIN_ROW_MENU_PLACEMENT}
          className="w-60 rounded-2xl border-slate-200 bg-background/95 p-2 shadow-sm backdrop-blur-sm dark:border-slate-800"
        >
          <DropdownMenuItem className={ITEM} disabled={pending} onSelect={() => void ask([device.device_id])}>
            <RefreshCw className="h-4 w-4 text-slate-500 dark:text-slate-400" aria-hidden />
            Ask to report
          </DropdownMenuItem>
          <DropdownMenuItem className={ITEM} onSelect={() => setNaming(true)}>
            <Pencil className="h-4 w-4 text-slate-500 dark:text-slate-400" aria-hidden />
            Name this device
          </DropdownMenuItem>
          <DropdownMenuItem className={ITEM} onSelect={() => void copyToClipboard(device.device_id)}>
            <Copy className="h-4 w-4 text-slate-500 dark:text-slate-400" aria-hidden />
            Copy device ID
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {naming && <RenameDialog storeId={storeId} device={device} open={naming} onOpenChange={setNaming} />}
    </>
  );
}

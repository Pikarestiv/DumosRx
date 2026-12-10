"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { SettingRow } from "@/components/settings/shared/settings-card";

interface DataSettingsSyncMaintenanceProps {
  handleForceFullResync: () => void;
}

export function DataSettingsSyncMaintenance({ handleForceFullResync }: DataSettingsSyncMaintenanceProps) {
  const [showForceResyncConfirm, setShowForceResyncConfirm] = useState(false);

  return (
    <>
      <SettingRow
        inline
        title="Re-download everything"
        description="Use this if this device shows different data from your other devices after a normal sync. It can take a while on a big catalogue or a slow connection."
      >
        <Button variant="outline" onClick={() => setShowForceResyncConfirm(true)}>
          Re-download
        </Button>
      </SettingRow>

      <ConfirmDialog
        open={showForceResyncConfirm}
        onOpenChange={setShowForceResyncConfirm}
        title="Re-download everything?"
        description="This device downloads every record from the cloud again, instead of only recent changes. Its own changes that haven't synced yet are sent first and are never thrown away."
        confirmLabel="Re-download everything"
        onConfirm={handleForceFullResync}
      />
    </>
  );
}

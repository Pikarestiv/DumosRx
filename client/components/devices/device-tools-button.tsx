"use client";

import { useState } from "react";
import { Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ResponsiveModal } from "@/components/ui/responsive-modal";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useStore } from "@/lib/context/store-context";
import { DeviceFindPanel } from "./device-find-panel";
import { DeviceConflictsPanel } from "./device-conflicts-panel";

// Inventory entry point for device tools; restaurants never track units.
export function DeviceToolsButton() {
  const [open, setOpen] = useState(false);
  const { storeType } = useStore();
  if (storeType === "restaurant") return null;

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Smartphone className="mr-2 h-4 w-4" />
        Find IMEI / serial
      </Button>
      <ResponsiveModal open={open} onOpenChange={setOpen} title={<>Devices</>} className="max-w-2xl">
        <Tabs defaultValue="find">
          <TabsList>
            <TabsTrigger value="find">Find</TabsTrigger>
            <TabsTrigger value="conflicts">Conflicts</TabsTrigger>
          </TabsList>
          <TabsContent value="find" className="mt-3"><DeviceFindPanel /></TabsContent>
          <TabsContent value="conflicts" className="mt-3"><DeviceConflictsPanel /></TabsContent>
        </Tabs>
      </ResponsiveModal>
    </>
  );
}

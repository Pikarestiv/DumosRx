import { useState } from "react";
import { toast } from "sonner";
import { useIssueSyncCommandMutation } from "@/lib/api/admin-hooks-sync";
import { plural } from "@/lib/admin/sync-device-cells";

export const SEND_DEVICE_REPORT = "send_device_report";

export function useAskDevicesToReport(storeId: string) {
  const issue = useIssueSyncCommandMutation(storeId);
  const [pending, setPending] = useState(false);

  const ask = async (deviceIds: string[]) => {
    if (deviceIds.length === 0 || pending) return;
    setPending(true);
    const results = await Promise.allSettled(
      deviceIds.map((deviceId) =>
        issue.mutateAsync({ device_id: deviceId, action: SEND_DEVICE_REPORT, table_name: null, record_id: null }),
      ),
    );
    setPending(false);
    const failed = results.filter((result) => result.status === "rejected").length;
    const asked = deviceIds.length - failed;
    if (failed === 0) {
      toast.success(`Asked ${plural(asked, "device")} to report. Each one sends on its next sync.`);
    } else if (asked === 0) {
      toast.error("Could not ask for a report. Try again.");
    } else {
      toast.warning(`Asked ${plural(asked, "device")} to report. ${plural(failed, "device")} could not be asked.`);
    }
  };

  return { ask, pending };
}

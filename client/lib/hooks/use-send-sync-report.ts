"use client";

import { useCallback, useState } from "react";
import { collectDeviceDiagnostics } from "@/lib/db/queries/diagnostics";
import { buildReport } from "@/components/settings/diagnostics/diagnostics-report";
import { sendDiagnosticsReport } from "@/lib/utils/diagnostics-delivery";
import { useStore } from "@/lib/context/store-context";
import { getDeviceId } from "@/lib/utils/device-id";
import { getDeviceLabel } from "@/lib/utils/device-label";
import { getLastSyncTime } from "@/lib/storage-keys";
import { APP_VERSION, BUILD_SHA } from "@/lib/constants";

export type ReportStatus = "idle" | "sending" | "sent" | "offline" | "failed";

/** Sends the existing diagnostics report; "sent" only once the server took it. */
export function useSendSyncReport(): { status: ReportStatus; send: () => Promise<void> } {
  const { storeProfile } = useStore();
  const [status, setStatus] = useState<ReportStatus>("idle");

  const send = useCallback(async () => {
    if (!navigator.onLine) {
      setStatus("offline");
      return;
    }
    setStatus("sending");
    try {
      const data = await collectDeviceDiagnostics();
      const report = buildReport(data, {
        Device: `${getDeviceLabel()} (${getDeviceId()})`,
        Build: `${APP_VERSION} · ${BUILD_SHA}`,
        Store: `${storeProfile?.name ?? "unknown"} (${storeProfile?.id ?? "unknown"})`,
        "Last sync": getLastSyncTime() ?? "never",
        Online: "yes",
      });
      await sendDiagnosticsReport({ report, storeName: storeProfile?.name, deviceLabel: getDeviceLabel() });
      setStatus("sent");
    } catch {
      setStatus("failed");
    }
  }, [storeProfile]);

  return { status, send };
}

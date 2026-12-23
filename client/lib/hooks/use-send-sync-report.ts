"use client";

import { useCallback, useEffect, useState } from "react";
import { collectDeviceDiagnostics } from "@/lib/db/queries/diagnostics";
import { buildReport } from "@/components/settings/diagnostics/diagnostics-report";
import { sendDiagnosticsReport } from "@/lib/utils/diagnostics-delivery";
import { useStore } from "@/lib/context/store-context";
import { getDeviceId } from "@/lib/utils/device-id";
import { getDeviceLabel } from "@/lib/utils/device-label";
import { getLastSyncTime, readJsonItem, STORAGE_KEYS, writeJsonItem } from "@/lib/storage-keys";
import { APP_VERSION, BUILD_SHA } from "@/lib/constants";

export type ReportStatus = "idle" | "sending" | "sent" | "offline" | "failed";

export const RESEND_THROTTLE_MS = 60_000;
const KEPT_REPORTS = 20;

interface SentReport {
  card: string;
  fingerprint: string;
  at: string;
}

function readSent(): SentReport[] {
  const stored = readJsonItem<unknown>(STORAGE_KEYS.syncReportsSent, []);
  return Array.isArray(stored) ? (stored as SentReport[]) : [];
}

function lastSentFor(card: string, fingerprint: string): string | null {
  const match = readSent().find((r) => r.card === card && r.fingerprint === fingerprint);
  return match?.at ?? null;
}

function rememberSent(entry: SentReport): void {
  writeJsonItem(
    STORAGE_KEYS.syncReportsSent,
    [entry, ...readSent().filter((r) => r.card !== entry.card)].slice(0, KEPT_REPORTS),
  );
}

/** Sends the existing diagnostics report. A successful send is remembered on
 *  the device per stuck card, and holds while that card's stuck set is unchanged. */
export function useSendSyncReport(card: string, fingerprint: string): {
  status: ReportStatus;
  sentAt: string | null;
  throttled: boolean;
  send: () => Promise<void>;
} {
  const { storeProfile } = useStore();
  const [status, setStatus] = useState<ReportStatus>("idle");
  const [sentAt, setSentAt] = useState<string | null>(() => lastSentFor(card, fingerprint));
  const [throttled, setThrottled] = useState(false);
  const [seen, setSeen] = useState(fingerprint);

  if (seen !== fingerprint) {
    setSeen(fingerprint);
    setSentAt(lastSentFor(card, fingerprint));
    setStatus("idle");
  }

  useEffect(() => {
    if (!throttled) return;
    const timer = setTimeout(() => setThrottled(false), RESEND_THROTTLE_MS);
    return () => clearTimeout(timer);
  }, [throttled]);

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
      const at = new Date().toISOString();
      rememberSent({ card, fingerprint, at });
      setSentAt(at);
      setThrottled(true);
      setStatus("sent");
    } catch {
      setStatus("failed");
    }
  }, [card, fingerprint, storeProfile]);

  return { status, sentAt, throttled, send };
}

import { Download, Monitor } from "lucide-react";
import { toast } from "sonner";
import { isIosDevice, isIosSafari } from "@/lib/utils/platform";
import type { AlertItem } from "@/lib/hooks/use-action-center-alerts";

const IOS_INSTALL_STEPS = "Tap Share, then Add to Home Screen";
const DOWNLOAD_OPTIONS_ROUTE = "/settings/app-updates";

export function buildGetTheAppAlert(canInstall: boolean, promptInstall: () => Promise<void>): AlertItem {
  const base = { id: "get-the-app", icon: Download, priority: "info" as const };

  if (canInstall) {
    return {
      ...base,
      title: "Install the App",
      description: "Add DumosRx to this device for faster access.",
      actionLabel: "Install",
      onAction: () => void promptInstall(),
    };
  }

  const { userAgent, maxTouchPoints } = navigator;
  if (isIosDevice(userAgent, maxTouchPoints) && isIosSafari(userAgent)) {
    return {
      ...base,
      title: "Add to Home Screen",
      description: `${IOS_INSTALL_STEPS}.`,
      actionLabel: "Show Me",
      onAction: () => toast.info(IOS_INSTALL_STEPS),
    };
  }

  return {
    ...base,
    title: "Get the App",
    description: "Install or download DumosRx for faster access.",
    actionLabel: "View Options",
    actionRoute: DOWNLOAD_OPTIONS_ROUTE,
  };
}

export function buildDesktopDownloadAlert(enabled: boolean): AlertItem | null {
  if (!enabled) return null;
  return {
    id: "desktop-download",
    title: "Desktop Download",
    description: "Get the DumosRx desktop app for Windows and Mac.",
    icon: Monitor,
    priority: "info",
    actionLabel: "Download",
    actionRoute: DOWNLOAD_OPTIONS_ROUTE,
  };
}

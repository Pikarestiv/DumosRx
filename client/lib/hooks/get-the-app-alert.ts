import { Download } from "lucide-react";
import { toast } from "sonner";
import { isIosDevice, isIosSafari } from "@/lib/utils/platform";
import type { AlertItem } from "@/lib/hooks/use-action-center-alerts";

const IOS_INSTALL_STEPS = "Tap Share, then Add to Home Screen";
const DESKTOP_DOWNLOAD = { label: "Desktop download", route: "/settings/system" };

export function buildGetTheAppAlert(canInstall: boolean, promptInstall: () => Promise<void>): AlertItem {
  const base = { id: "get-the-app", icon: Download, priority: "info" as const };

  if (canInstall) {
    return {
      ...base,
      title: "Install the App",
      description: "Add DumosRx to this device for faster access.",
      actionLabel: "Install",
      onAction: () => void promptInstall(),
      secondaryAction: DESKTOP_DOWNLOAD,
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
      secondaryAction: DESKTOP_DOWNLOAD,
    };
  }

  return {
    ...base,
    title: "Get the App",
    description: "Install or download DumosRx for faster access.",
    actionLabel: "View Options",
    actionRoute: DESKTOP_DOWNLOAD.route,
  };
}

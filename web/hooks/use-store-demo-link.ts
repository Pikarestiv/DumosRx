import { useState } from "react";
import { toast } from "sonner";
import { useStoreDemoLinkMutation } from "@/lib/api/admin-hooks-stores";
import { getAppURL } from "@/lib/constants";
import { appUrlEnvironmentMismatch } from "@/lib/app-url-environment";
import type { AdminStoreSummary } from "@/lib/types/admin";

/** Store Fleet actions for a demo store's permanent sign-in link. See docs/ADMIN_IMPERSONATION.md#demo-login-links. */
export function useStoreDemoLink() {
  const [regenerateTarget, setRegenerateTarget] = useState<AdminStoreSummary | null>(null);
  const demoLinkMutation = useStoreDemoLinkMutation();

  const issueAndCopy = async (store: AdminStoreSummary, regenerate: boolean) => {
    let url: string;
    try {
      const { key } = await demoLinkMutation.mutateAsync({ id: store.id, regenerate });
      url = `${getAppURL()}/demo#key=${encodeURIComponent(key)}`;
    } catch (err) {
      toast.error("Demo Link Failed", {
        description: (err instanceof Error && err.message) || "Could not get the demo link.",
      });
      return;
    }

    try {
      await navigator.clipboard.writeText(url);
    } catch {
      toast.info("Copy this demo link", { description: url });
      return;
    }

    const mismatch = appUrlEnvironmentMismatch();
    if (mismatch) {
      toast.warning("Demo link copied, but it points at production", {
        description: `You're on ${mismatch.apiEnv}, yet the link opens ${mismatch.appUrl}, where this key does not exist. Set the App URL under "Server Config" first.`,
      });
      return;
    }
    toast.success(regenerate ? "New demo link copied" : "Demo link copied", {
      description: regenerate
        ? `The previous link for ${store.name} no longer works.`
        : `Anyone opening it is signed in as the owner of ${store.name}.`,
    });
  };

  return {
    copyDemoLink: (store: AdminStoreSummary) => void issueAndCopy(store, false),
    regenerateTarget,
    requestRegenerate: setRegenerateTarget,
    clearRegenerateTarget: () => setRegenerateTarget(null),
    confirmRegenerate: () => {
      if (regenerateTarget) void issueAndCopy(regenerateTarget, true);
      setRegenerateTarget(null);
    },
  };
}

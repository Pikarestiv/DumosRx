import { useState } from "react";
import { toast } from "sonner";
import { useStoreDemoLinkMutation, useStoreOnboardingLinkMutation } from "@/lib/api/admin-hooks-stores";
import { getAppURL } from "@/lib/constants";
import { appUrlEnvironmentMismatch } from "@/lib/app-url-environment";
import type { AdminStoreSummary } from "@/lib/types/admin";

interface LinkCopy {
  failedTitle: string;
  copiedTitle: string;
  copiedDescription: (expiresIn?: number) => string;
}

async function issueAndCopy(fetchKey: () => Promise<{ key: string; expires_in?: number }>, copy: LinkCopy) {
  let url: string;
  let expiresIn: number | undefined;
  try {
    const { key, expires_in } = await fetchKey();
    expiresIn = expires_in;
    url = `${getAppURL()}/start#key=${encodeURIComponent(key)}`;
  } catch (err) {
    toast.error(copy.failedTitle, {
      description: (err instanceof Error && err.message) || "Could not get the link.",
    });
    return;
  }

  try {
    await navigator.clipboard.writeText(url);
  } catch {
    toast.info("Copy this link", { description: url });
    return;
  }

  const mismatch = appUrlEnvironmentMismatch();
  if (mismatch) {
    toast.warning("Link copied, but it points at production", {
      description: `You're on ${mismatch.apiEnv}, yet the link opens ${mismatch.appUrl}, where this key does not exist. Set the App URL under "Server Config" first.`,
    });
    return;
  }
  toast.success(copy.copiedTitle, { description: copy.copiedDescription(expiresIn) });
}

/** Store Fleet actions for sign-in links: a demo store's permanent link and a real store's one-time link. See docs/ADMIN_IMPERSONATION.md#demo-login-links. */
export function useStoreDemoLink() {
  const [regenerateTarget, setRegenerateTarget] = useState<AdminStoreSummary | null>(null);
  const demoLinkMutation = useStoreDemoLinkMutation();
  const onboardingLinkMutation = useStoreOnboardingLinkMutation();

  const copyDemoLink = (store: AdminStoreSummary, regenerate: boolean) =>
    void issueAndCopy(() => demoLinkMutation.mutateAsync({ id: store.id, regenerate }), {
      failedTitle: "Demo Link Failed",
      copiedTitle: regenerate ? "New demo link copied" : "Demo link copied",
      copiedDescription: () =>
        regenerate
          ? `The previous link for ${store.name} no longer works.`
          : `Anyone opening it is signed in as the owner of ${store.name}.`,
    });

  const copyOnboardingLink = (store: AdminStoreSummary) =>
    void issueAndCopy(() => onboardingLinkMutation.mutateAsync(store.id), {
      failedTitle: "Sign-in Link Failed",
      copiedTitle: "One-time sign-in link copied",
      copiedDescription: (expiresIn = 1800) =>
        `It signs in as the owner of ${store.name}, expires in ${Math.round(expiresIn / 60)} minutes and works once.`,
    });

  return {
    copyDemoLink: (store: AdminStoreSummary) => copyDemoLink(store, false),
    copyOnboardingLink,
    regenerateTarget,
    requestRegenerate: setRegenerateTarget,
    clearRegenerateTarget: () => setRegenerateTarget(null),
    confirmRegenerate: () => {
      if (regenerateTarget) copyDemoLink(regenerateTarget, true);
      setRegenerateTarget(null);
    },
  };
}

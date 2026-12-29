import { useState } from "react";
import { toast } from "sonner";
import { useStoreDemoLinkMutation, useStoreOnboardingLinkMutation } from "@/lib/api/admin-hooks-stores";
import { getAppURL } from "@/lib/constants";
import { appUrlEnvironmentMismatch, isProductionApi } from "@/lib/app-url-environment";
import type { AdminStoreSummary } from "@/lib/types/admin";

interface LinkCopy {
  failedTitle: string;
  copiedTitle: string;
  copiedDescription: (expiresIn?: number) => string;
}

const keyLink = (key: string) => `${getAppURL()}/start#key=${encodeURIComponent(key)}`;

async function issueAndCopy(fetchLink: () => Promise<{ url: string; expiresIn?: number }>, copy: LinkCopy) {
  let url: string;
  let expiresIn: number | undefined;
  try {
    ({ url, expiresIn } = await fetchLink());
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
      description: `You're on ${mismatch.apiEnv}, yet the link opens ${mismatch.appUrl}, where this link does not work. Set the App URL under "Server Config" first.`,
    });
    return;
  }
  toast.success(copy.copiedTitle, { description: copy.copiedDescription(expiresIn) });
}

/** Store Fleet actions for sign-in links: a demo store's permanent link and a real store's one-time link. See docs/ADMIN_IMPERSONATION.md#demo-login-links. */
export function useStoreDemoLink() {
  const [regenerateTarget, setRegenerateTarget] = useState<AdminStoreSummary | null>(null);
  const [slugTarget, setSlugTarget] = useState<AdminStoreSummary | null>(null);
  const demoLinkMutation = useStoreDemoLinkMutation();
  const onboardingLinkMutation = useStoreOnboardingLinkMutation();

  const copyDemoLink = (store: AdminStoreSummary, regenerate: boolean) =>
    void issueAndCopy(async () => ({ url: keyLink((await demoLinkMutation.mutateAsync({ id: store.id, regenerate })).key) }), {
      failedTitle: "Demo Link Failed",
      copiedTitle: regenerate ? "New demo link copied" : "Demo link copied",
      copiedDescription: () =>
        regenerate
          ? `The previous link for ${store.name} no longer works.`
          : `Anyone opening it is signed in as the owner of ${store.name}.`,
    });

  const copyOnboardingLink = (store: AdminStoreSummary) =>
    void issueAndCopy(async () => {
      const { key, expires_in } = await onboardingLinkMutation.mutateAsync(store.id);
      return { url: keyLink(key), expiresIn: expires_in };
    }, {
      failedTitle: "Sign-in Link Failed",
      copiedTitle: "One-time sign-in link copied",
      copiedDescription: (expiresIn = 1800) =>
        `It signs in as the owner of ${store.name}, expires in ${Math.round(expiresIn / 60)} minutes and works once.`,
    });

  const saveSlug = async (slug: string) => {
    const store = slugTarget;
    if (!store) return;
    let saved: string | null;
    try {
      saved = (await demoLinkMutation.mutateAsync({ id: store.id, slug: slug || null })).slug;
    } catch (err) {
      toast.error("Memorable Link Failed", { description: (err instanceof Error && err.message) || "Could not save the link." });
      return;
    }
    setSlugTarget(null);
    if (!saved) {
      toast.success("Memorable link removed", { description: `${store.name} is reachable by its demo link only.` });
      return;
    }
    await issueAndCopy(() => Promise.resolve({ url: `${getAppURL()}/start/${saved}` }), {
      failedTitle: "Memorable Link Failed",
      copiedTitle: "Memorable demo link copied",
      copiedDescription: () => `Anyone opening it is signed in as the owner of ${store.name}. It works off production only.`,
    });
  };

  return {
    copyDemoLink: (store: AdminStoreSummary) => copyDemoLink(store, false),
    slugTarget,
    slugPending: demoLinkMutation.isPending,
    requestSlug: isProductionApi() ? undefined : setSlugTarget,
    clearSlugTarget: () => setSlugTarget(null),
    saveSlug: (slug: string) => void saveSlug(slug),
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

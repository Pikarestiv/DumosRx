import { useState } from "react";
import { toast } from "sonner";
import { useStoreDemoLinkMutation } from "@/lib/api/admin-hooks-stores";
import { getAppURL } from "@/lib/constants";
import { appUrlEnvironmentMismatch, isProductionApi } from "@/lib/app-url-environment";
import type { AdminStoreSummary } from "@/lib/types/admin";

async function copyLink(url: string, storeName: string) {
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
  toast.success("Memorable demo link copied", {
    description: `Anyone opening it is signed in as the owner of ${storeName}. It works off production only.`,
  });
}

/** Memorable /start/<slug> demo links, offered off production only. See docs/ADMIN_IMPERSONATION.md#demo-login-links. */
export function useDemoSlug() {
  const [slugTarget, setSlugTarget] = useState<AdminStoreSummary | null>(null);
  const demoLinkMutation = useStoreDemoLinkMutation();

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
    await copyLink(`${getAppURL()}/start/${saved}`, store.name);
  };

  return {
    slugTarget,
    slugPending: demoLinkMutation.isPending,
    requestSlug: isProductionApi() ? undefined : setSlugTarget,
    clearSlugTarget: () => setSlugTarget(null),
    saveSlug: (slug: string) => void saveSlug(slug),
  };
}

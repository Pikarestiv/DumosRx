"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { apiClient } from "@/lib/api/client";
import { useAuth } from "@/lib/context/auth-context";
import { setActiveStoreId } from "@/lib/db/core";
import { getLocalStores } from "@/lib/db/queries/setup";
import { setStoredActiveStoreId } from "@/lib/storage-keys";
import { isInAppBrowser } from "@/lib/utils/platform";
import { useOnboardingSync } from "@/app/setup/use-onboarding-sync";

export const SIGN_IN_LINK_INVALID = "This link is no longer valid or has already been used. Ask for a new one.";
export const SIGN_IN_LINK_OTHER_STORE =
  "This browser is already set up for another store. Open the link in a private window or a different browser.";
export const SIGN_IN_LINK_LOAD_FAILED =
  "We could not load the store. Check your internet connection and ask for a new link if this one no longer works.";

function readLinkKey(): string | null {
  return new URLSearchParams(window.location.hash.replace(/^#/, "")).get("key");
}

/** Signs a browser into a store from a demo or one-time sign-in link by running the cloud-restore onboarding path with the link's owner token. See docs/ADMIN_IMPERSONATION.md#one-time-onboarding-links. */
export function useSignInLink() {
  const router = useRouter();
  const { login, linkWithToken } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [inAppBrowser, setInAppBrowser] = useState(false);
  const hasRun = useRef(false);

  const { syncProgress, syncStatus, startSyncProcess } = useOnboardingSync({
    login,
    navigate: (path) => router.replace(path),
    setStep: (step) => {
      if (step !== "syncing") setError(SIGN_IN_LINK_LOAD_FAILED);
    },
    notifyDeviceDataChanged: () => {},
    onNoLocalAccounts: () => {},
  });

  useEffect(() => {
    if (hasRun.current) return;
    hasRun.current = true;

    const inApp = isInAppBrowser(navigator.userAgent);
    const key = inApp ? null : readLinkKey();
    if (!inApp) window.history.replaceState({}, "", window.location.pathname);

    void (async () => {
      if (inApp) return setInAppBrowser(true);
      if (!key) return setError(SIGN_IN_LINK_INVALID);

      const session = await apiClient.consumeDemoLink(key).catch(() => null);
      if (!session) return setError(SIGN_IN_LINK_INVALID);

      const localStores = await getLocalStores();
      if (localStores.some((store) => store.id !== session.store_id)) {
        return setError(SIGN_IN_LINK_OTHER_STORE);
      }

      linkWithToken(session.token);
      setStoredActiveStoreId(session.store_id);
      setActiveStoreId(session.store_id);
      await startSyncProcess(session.user.email);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { error, inAppBrowser, syncProgress, syncStatus };
}

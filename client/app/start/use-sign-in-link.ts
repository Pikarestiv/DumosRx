"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { apiClient } from "@/lib/api/client";
import { useAuth } from "@/lib/context/auth-context";
import { setActiveStoreId } from "@/lib/db/core";
import { getLocalStores } from "@/lib/db/queries/setup";
import { setStoredActiveStoreId } from "@/lib/storage-keys";
import { useOnboardingSync } from "@/app/setup/use-onboarding-sync";

export const DEMO_LINK_INVALID = "This demo link is no longer valid";
export const DEMO_LINK_OTHER_STORE =
  "This browser is already set up for another store. Open the demo link in a private window or a different browser.";
export const DEMO_LINK_LOAD_FAILED =
  "We could not load the demo store. Check your internet connection and open the link again.";

function readDemoKey(): string | null {
  return new URLSearchParams(window.location.hash.replace(/^#/, "")).get("key");
}

/** Signs a browser into a demo store from its permanent link by running the cloud-restore onboarding path with the link's owner token. See docs/ADMIN_IMPERSONATION.md#demo-login-links. */
export function useDemoLinkSignIn() {
  const router = useRouter();
  const { login, linkWithToken } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const hasRun = useRef(false);

  const { syncProgress, syncStatus, startSyncProcess } = useOnboardingSync({
    login,
    navigate: (path) => router.replace(path),
    setStep: (step) => {
      if (step !== "syncing") setError(DEMO_LINK_LOAD_FAILED);
    },
    notifyDeviceDataChanged: () => {},
    onNoLocalAccounts: () => {},
  });

  useEffect(() => {
    if (hasRun.current) return;
    hasRun.current = true;

    const key = readDemoKey();
    window.history.replaceState({}, "", window.location.pathname);

    void (async () => {
      if (!key) return setError(DEMO_LINK_INVALID);

      const session = await apiClient.consumeDemoLink(key).catch(() => null);
      if (!session) return setError(DEMO_LINK_INVALID);

      const localStores = await getLocalStores();
      if (localStores.some((store) => store.id !== session.store_id)) {
        return setError(DEMO_LINK_OTHER_STORE);
      }

      linkWithToken(session.token);
      setStoredActiveStoreId(session.store_id);
      setActiveStoreId(session.store_id);
      await startSyncProcess(session.user.email);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { error, syncProgress, syncStatus };
}

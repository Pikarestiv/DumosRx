"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { apiClient, type SignInLinkCredential } from "@/lib/api/client";
import { useAuth } from "@/lib/context/auth-context";
import { setActiveStoreId } from "@/lib/db/core";
import { getLocalStores } from "@/lib/db/queries/setup";
import { setStoredActiveStoreId } from "@/lib/storage-keys";
import { isInAppBrowser } from "@/lib/utils/platform";
import { useOnboardingSync } from "@/app/setup/use-onboarding-sync";
import { clearPreviousStoreFromDevice } from "@/app/setup/clear-previous-store";

export const SIGN_IN_LINK_INVALID = "This link is no longer valid or has already been used. Ask for a new one.";
export const SIGN_IN_LINK_KEPT =
  "Nothing was changed and the link was not used. Open it again here to switch stores, or in a private window or another browser.";
export const SIGN_IN_LINK_LOAD_FAILED =
  "We could not load the store. Check your internet connection and ask for a new link if this one no longer works.";

export interface PendingStoreSwitch {
  credential: SignInLinkCredential;
  currentStoreName: string;
  targetStoreName: string;
}

const DEMO_SLUG_PATH = /^\/start\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/;

function readLinkCredential(): SignInLinkCredential | null {
  const slug = DEMO_SLUG_PATH.exec(window.location.pathname)?.[1];
  if (slug) return { slug };
  const key = new URLSearchParams(window.location.hash.replace(/^#/, "")).get("key");
  return key ? { key } : null;
}

/** Signs a browser into a store from a demo link (`#key=` or a dev-only `/start/<slug>`) or a one-time sign-in link by running the cloud-restore onboarding path with the link's owner token. See docs/ADMIN_IMPERSONATION.md#one-time-onboarding-links. */
export function useSignInLink() {
  const router = useRouter();
  const { login, linkWithToken } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [inAppBrowser, setInAppBrowser] = useState(false);
  const [pendingSwitch, setPendingSwitch] = useState<PendingStoreSwitch | null>(null);
  const hasRun = useRef(false);
  const switchConfirmed = useRef(false);

  const { syncProgress, syncStatus, startSyncProcess } = useOnboardingSync({
    login,
    navigate: (path) => router.replace(path),
    setStep: (step) => {
      if (step !== "syncing") setError(SIGN_IN_LINK_LOAD_FAILED);
    },
    notifyDeviceDataChanged: () => {},
    onNoLocalAccounts: () => {},
  });

  const signIn = async (credential: SignInLinkCredential) => {
    const session = await apiClient.consumeDemoLink(credential).catch(() => null);
    if (!session) return setError(SIGN_IN_LINK_INVALID);

    linkWithToken(session.token);
    setStoredActiveStoreId(session.store_id);
    setActiveStoreId(session.store_id);
    await startSyncProcess(session.user.email);
  };

  useEffect(() => {
    if (hasRun.current) return;
    hasRun.current = true;

    const inApp = isInAppBrowser(navigator.userAgent);
    const credential = inApp ? null : readLinkCredential();
    if (!inApp) window.history.replaceState({}, "", window.location.pathname);

    void (async () => {
      if (inApp) return setInAppBrowser(true);
      if (!credential) return setError(SIGN_IN_LINK_INVALID);

      const target = await apiClient.peekDemoLink(credential).catch(() => null);
      if (!target) return setError(SIGN_IN_LINK_INVALID);

      const localStores = await getLocalStores();
      const targetIsOnDevice = localStores.some((store) => store.id === target.store_id);
      if (localStores.length > 0 && !targetIsOnDevice) {
        const currentStoreName = localStores.map((store) => store.name).join(", ");
        return setPendingSwitch({ credential, currentStoreName, targetStoreName: target.store_name });
      }

      await signIn(credential);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const confirmSwitch = async () => {
    if (!pendingSwitch) return;
    switchConfirmed.current = true;
    const { credential } = pendingSwitch;
    setPendingSwitch(null);
    try {
      await clearPreviousStoreFromDevice();
    } catch (err) {
      console.error("Clearing the previous store failed", err);
      return setError(SIGN_IN_LINK_LOAD_FAILED);
    }
    await signIn(credential);
  };

  const cancelSwitch = () => {
    if (switchConfirmed.current) return;
    setPendingSwitch(null);
    setError(SIGN_IN_LINK_KEPT);
  };

  return { error, inAppBrowser, pendingSwitch, confirmSwitch, cancelSwitch, syncProgress, syncStatus };
}

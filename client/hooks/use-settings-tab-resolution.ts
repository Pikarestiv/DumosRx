import { useCallback, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  ALL_SETTINGS_TABS,
  canAccessSettingsTab,
  resolveSettingsTabAlias,
  SETTINGS_FALLBACK_TAB,
} from "@/lib/constants/settings-tabs";
import { isTillInspectionSession } from "@/lib/utils/till-inspection";
import { isImpersonatedSession } from "@/lib/utils/impersonation";

// Resolves `/settings/<tab>` to an internal tab, redirecting the legacy URLs to their new names and applying the one permission rule the tab rail, th…
// Rationale: docs/CLIENT_COMMENTS.md#block-hooks-use-settings-tab-resolution-ts-L9
interface Params {
  tabParam: string | undefined;
  activeTab: string;
  setActiveTab: (tab: string) => void;
  isAdmin: boolean;
  isOwner: boolean;
  hasKey: (key: string) => boolean;
  isCloudLinked: boolean;
  openCloudLink: (open: boolean) => void;
}

export function useSettingsTabResolution({
  tabParam,
  activeTab,
  setActiveTab,
  isAdmin,
  isOwner,
  hasKey,
  isCloudLinked,
  openCloudLink,
}: Params) {
  const router = useRouter();
  const canAccessTab = useCallback(
    (tab: string) =>
      canAccessSettingsTab(tab, isAdmin, hasKey, {
        inspecting: isTillInspectionSession(),
        impersonating: isImpersonatedSession(),
        isOwner,
      }),
    [isAdmin, isOwner, hasKey],
  );

  useEffect(() => {
    if (!tabParam) return;

    const internalTab = resolveSettingsTabAlias(tabParam);
    if (internalTab !== tabParam) {
      if (tabParam === "cloud" && !isCloudLinked) openCloudLink(true);
      router.replace(`/settings/${internalTab}${window.location.search}${window.location.hash}`, { scroll: false });
    }

    if (!(ALL_SETTINGS_TABS as readonly string[]).includes(internalTab)) return;

    if (!canAccessTab(internalTab)) {
      setActiveTab(SETTINGS_FALLBACK_TAB);
      return;
    }

    if (activeTab !== internalTab) setActiveTab(internalTab);
    // openCloudLink is a useState setter (referentially stable); depending on the whole sync-state object reran this on every…
    // Rationale: docs/CLIENT_COMMENTS.md#line-hooks-use-settings-tab-resolution-ts-L69
  }, [tabParam, isCloudLinked, canAccessTab, activeTab, setActiveTab, openCloudLink, router]);

  return { canAccessTab };
}

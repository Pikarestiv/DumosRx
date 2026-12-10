"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter, useParams } from "next/navigation";
import { useTheme } from "@/components/theme-provider";
import { useStore, StoreType } from "@/lib/context/store-context";
import { useAuth } from "@/lib/context/auth-context";
import { hasPermission } from "@/lib/hooks/use-permissions";
import { toast } from "sonner";
import { useFeatureGate } from "@/lib/hooks/use-feature-gate";
import { storeTypeOption } from "@/lib/store-type-switch";
import { useSettingsForm } from "./use-settings-form";
import { useSettingsSecurity } from "./use-settings-security";
import { useSettingsSync } from "./use-settings-sync";
import { useSettingsTabResolution } from "./use-settings-tab-resolution";
import { isAccountOwnerRole, resolveSettingsTabAlias, SETTINGS_FALLBACK_TAB } from "@/lib/constants/settings-tabs";

// Resolves the user's typed/selected auto-sync interval against the store's plan-tier minimum.
// Rationale: docs/CLIENT_COMMENTS.md#block-hooks-use-settings-ts-L17
export function resolveAutoSyncInterval(
  rawInput: string,
  enabled: boolean,
  minimumMinutes: number,
): number {
  const parsed = parseInt(rawInput, 10);
  let interval = Number.isNaN(parsed) ? 15 : parsed;
  if (enabled && interval < minimumMinutes) {
    interval = minimumMinutes;
  }
  return interval;
}

export function useSettings() {
  const { theme, setTheme } = useTheme();
  const { user, isAdmin, changePin, isCloudLinked, permissionGroup } = useAuth();
  const {
    storeProfile,
    storeType,
    updateStoreProfile,
    theme: activeTheme,
    setTheme: setAppTheme,
    refetch: refetchStore,
  } = useStore();

  const { minimumSyncIntervalMinutes, canAccessLoyaltyProgramPlan } = useFeatureGate();

  const router = useRouter();
  const params = useParams();
  const tabParam = params?.tab as string;
  const [activeTab, setActiveTab] = useState(resolveSettingsTabAlias(tabParam || SETTINGS_FALLBACK_TAB));
  const [isDesktop, setIsDesktop] = useState(true);

  // "/settings" (root, isIndex) and "/settings/[tab]" are separate route chunks even though they render the same SettingsCli…
  // Rationale: docs/CLIENT_COMMENTS.md#line-hooks-use-settings-ts-L58
  useEffect(() => {
    router.prefetch(`/settings/${SETTINGS_FALLBACK_TAB}`);
  }, [router]);

  const securityState = useSettingsSecurity(changePin);
  const syncState = useSettingsSync(isCloudLinked, refetchStore);
  const formState = useSettingsForm(storeProfile, minimumSyncIntervalMinutes);

  const {
    localName,
    localAddress,
    localPhone,
    localEmail,
    localPcn,
    localRegistrationNumber,
    localTaxNumber,
    showRetailSuggestions,
    requirePaymentAccount,
    loyaltyProgramEnabled,
    enabledPaymentMethods,
    autoSyncEnabled,
    autoSyncInterval,
    setAutoSyncInterval,
    setLocalLogo,
  } = formState;

  // Responsive Effect
  useEffect(() => {
    const handleResize = () => setIsDesktop(window.innerWidth >= 768);
    handleResize();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const hasKey = useCallback(
    (key: string) => hasPermission(user, permissionGroup, key),
    [user, permissionGroup],
  );

  const { canAccessTab } = useSettingsTabResolution({
    tabParam,
    activeTab,
    setActiveTab,
    isAdmin,
    isOwner: isAccountOwnerRole(user?.role),
    hasKey,
    isCloudLinked,
    openCloudLink: syncState.setIsCloudLinkOpen,
  });

  // Tab change handler that updates URL
  const handleTabChange = (value: string) => {
    if (activeTab !== value) {
      setActiveTab(value);
    }

    router.replace(`/settings/${value}`, { scroll: false });
  };

  // Handlers
  const handleSaveProfile = () => {
    void updateStoreProfile({
      name: localName,
      address: localAddress,
      phone: localPhone,
      email: localEmail,
      pcn_license: localPcn,
      registration_number: localRegistrationNumber,
      tax_number: localTaxNumber,
      show_retail_suggestions: showRetailSuggestions ? 1 : 0,
      require_payment_account: requirePaymentAccount ? 1 : 0,
      // Only meaningful (and shown) for Pro/Enterprise stores — see
      // canUseLoyaltyProgram — but persisted here regardless so the value
      // is preserved if the store later downgrades and re-upgrades.
      loyalty_program_enabled: loyaltyProgramEnabled ? 1 : 0,
      enabled_payment_methods: JSON.stringify(enabledPaymentMethods),
      updated_at: new Date().toISOString(),
    });
    toast.success("Store profile updated");
  };

  const handleSaveAutoSyncSettings = () => {
    const interval = resolveAutoSyncInterval(
      autoSyncInterval,
      autoSyncEnabled,
      minimumSyncIntervalMinutes,
    );
    if (interval.toString() !== autoSyncInterval) {
      setAutoSyncInterval(interval.toString());
    }

    void updateStoreProfile({
      auto_sync_enabled: autoSyncEnabled ? 1 : 0,
      auto_sync_interval: interval,
    });
    toast.success("Auto-sync preferences updated");
  };

  const handleLogoUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 1024 * 1024) {
      toast.error("Logo file too large. Max 1MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      const base64 = e.target?.result as string;
      setLocalLogo(base64);
      void updateStoreProfile({ logo_url: base64 });
      toast.success("Logo updated successfully");
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveLogo = () => {
    setLocalLogo("");
    void updateStoreProfile({ logo_url: "" });
    toast.success("Logo removed");
  };

  const handleSwitchVertical = (type: StoreType) => {
    void updateStoreProfile({ store_type: type });
    toast.success(`Switched to ${storeTypeOption(type).label}`);
  };

  return {
    storeProfile,
    user,
    theme,
    setTheme,
    isAdmin,
    canAccessTab,
    isCloudLinked,
    storeType,
    canAccessLoyaltyProgramPlan,
    activeTheme,
    setAppTheme,
    activeTab,
    setActiveTab,
    handleTabChange,
    isDesktop,
    ...securityState,
    ...syncState,
    ...formState,
    handleSaveProfile,
    handleSaveAutoSyncSettings,
    handleLogoUpload,
    handleRemoveLogo,
    handleSwitchVertical,
  };
}

/** Panels take this whole bag instead of having each field threaded through
 * as its own prop — see app/(dashboard)/settings/[tab]/panels/. */
export type SettingsState = ReturnType<typeof useSettings>;

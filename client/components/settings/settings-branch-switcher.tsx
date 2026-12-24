"use client";

import { HeaderStoreSwitcher } from "@/components/dashboard/header-store-switcher";
import { useAuth } from "@/lib/context/auth-context";
import { useStore } from "@/lib/context/store-context";

export function SettingsBranchSwitcher() {
  const { isAdmin } = useAuth();
  const { storeProfile, availableStores, activeStoreId, switchStore } = useStore();

  return (
    <HeaderStoreSwitcher
      storeProfile={storeProfile}
      availableStores={availableStores}
      activeStoreId={activeStoreId}
      onSwitchStore={switchStore}
      isAdmin={isAdmin}
      triggerClassName="h-10 w-full gap-2 pointer-coarse:my-0 pointer-coarse:py-0 rounded-lg border border-slate-300 bg-slate-50 px-2.5 text-sm font-semibold dark:border-slate-700 dark:bg-slate-800/60 [&_svg]:h-4 [&_svg]:w-4"
    />
  );
}

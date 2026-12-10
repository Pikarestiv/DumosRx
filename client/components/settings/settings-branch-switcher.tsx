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
      triggerClassName="w-full gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold dark:border-slate-700 dark:bg-slate-800/60 [&_svg]:h-4 [&_svg]:w-4"
    />
  );
}

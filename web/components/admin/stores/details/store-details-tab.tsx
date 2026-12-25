"use client";

import type { StoreActions } from "@/hooks/use-store-actions";
import type { AdminStoreDetail } from "@/lib/types/admin-store-detail";
import { AccountManagerCard } from "./account-manager-card";
import { StoreOwnerSection } from "./store-owner-section";
import { HowCustomersPaySection, StoreProfileSection } from "./store-profile-section";
import { StoreStatusCard } from "./store-status-card";

export function StoreDetailsTab({ store, actions }: { store: AdminStoreDetail; actions: StoreActions }) {
  return (
    <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="space-y-6">
        <StoreProfileSection store={store} />
        <HowCustomersPaySection store={store} />
      </div>
      <div className="space-y-6">
        <StoreOwnerSection store={store} />
        <AccountManagerCard store={store} />
        <StoreStatusCard store={store} actions={actions} />
      </div>
    </div>
  );
}

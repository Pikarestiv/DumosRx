"use client";

import { AccountManagerCard } from "@/components/admin/stores/details/account-manager-card";
import { StoreOwnerCard, StorePaymentsCard, StoreProfileCard } from "@/components/admin/stores/details/store-detail-sections";
import type { StoreActions } from "@/hooks/use-store-actions";
import type { AdminStoreDetail } from "@/lib/types/admin-store-detail";

export function StoreDetailsTab({ store }: { store: AdminStoreDetail; actions: StoreActions }) {
  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
      <StoreProfileCard store={store} />
      <StoreOwnerCard store={store} />
      <AccountManagerCard store={store} />
      <StorePaymentsCard store={store} />
    </div>
  );
}

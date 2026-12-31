"use client";

import type { AdminStoreDetail } from "@/lib/types/admin";
import { StoreActivityCard } from "./store-activity-card";
import { StorePaymentsCard } from "./store-payments-card";

export function StoreActivityTab({ store }: { store: AdminStoreDetail }) {
  return (
    <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <StoreActivityCard storeId={store.id} storeName={store.name} />
      <StorePaymentsCard store={store} />
    </div>
  );
}

"use client";

import type { StoreActions } from "@/hooks/use-store-actions";
import type { AdminStoreDetail } from "@/lib/types/admin-store-detail";
import { StoreInTheStoreCard } from "./store-in-the-store-card";
import { StoreNeedsYouCard } from "./store-needs-you-card";
import { StoreOverviewNumbers } from "./store-overview-numbers";
import { StorePeopleCard } from "./store-people-card";
import { StorePlanCard } from "./store-plan-card";
import { StoreSalesChart } from "./store-sales-chart";

export function StoreOverviewTab({ store, actions }: { store: AdminStoreDetail; actions: StoreActions }) {
  return (
    <div className="space-y-6">
      <StoreNeedsYouCard store={store} actions={actions} />
      <StoreOverviewNumbers store={store} />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:grid-rows-[auto_auto_1fr] xl:items-start">
        {store.overview && (
          <div className="xl:col-start-1 xl:row-[1/span_2]">
            <StoreSalesChart overview={store.overview} />
          </div>
        )}
        <div className="xl:col-start-2 xl:row-start-1">
          <StorePlanCard store={store} actions={actions} />
        </div>
        <div className="xl:col-start-2 xl:row-[2/span_2]">
          <StorePeopleCard store={store} />
        </div>
        <div className={store.overview ? "xl:col-start-1 xl:row-start-3" : "xl:col-start-1 xl:row-[1/span_3]"}>
          <StoreInTheStoreCard store={store} />
        </div>
      </div>
    </div>
  );
}

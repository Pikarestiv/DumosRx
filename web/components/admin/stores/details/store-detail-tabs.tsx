"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { AdminStoreDetail, AdminStoreSyncState, AdminStoreSyncTone } from "@/lib/types/admin";
import { adminStoreDetailPath } from "@/lib/admin-routes";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAdminAuthStore, checkHasPermission } from "@/lib/store/use-admin-auth-store";
import { StoreOverviewTab } from "@/components/admin/stores/details/store-overview-tab";
import { StoreStorefrontTab } from "@/components/admin/stores/details/store-storefront-tab";
import { StoreSyncTab } from "@/components/admin/stores/details/store-sync-tab";
import { StoreActivityTab } from "@/components/admin/stores/details/store-activity-tab";
import { StoreDetailsTab } from "@/components/admin/stores/details/store-details-tab";
import type { StoreActions } from "@/hooks/use-store-actions";

type StoreDetailTab = "overview" | "storefront" | "sync" | "activity" | "details";

function resolveTab(value: string | null | undefined, canViewSync: boolean): StoreDetailTab {
  switch (value ?? "") {
    case "sync":
      return canViewSync ? "sync" : "overview";
    case "storefront":
      return "storefront";
    case "activity":
      return "activity";
    case "details":
      return "details";
    default:
      return "overview";
  }
}

function toneClasses(tone: AdminStoreSyncTone): string {
  switch (tone) {
    case "red":
      return "bg-rose-50 text-rose-800 dark:bg-rose-950 dark:text-rose-300";
    case "amber":
      return "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300";
    case "green":
      return "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300";
    case "neutral":
      return "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300";
  }
}

function SyncBadge({ state }: { state: AdminStoreSyncState | undefined }) {
  if (!state?.badge) return null;

  return (
    <span className={`rounded-full px-2 py-0.5 text-sm font-semibold ${toneClasses(state.tone)}`}>
      {state.badge}
    </span>
  );
}

function syncAnnouncement(state: AdminStoreSyncState | undefined): string {
  if (!state) return "";

  return state.badge ? `Sync: ${state.label}, ${state.badge}` : `Sync: ${state.label}`;
}

const TRIGGER =
  "h-11 flex-none gap-2 rounded-none border-0 border-b-2 border-transparent px-0 text-base font-semibold text-slate-500 shadow-none data-[state=active]:border-indigo-600 data-[state=active]:bg-transparent data-[state=active]:text-slate-900 data-[state=active]:shadow-none dark:text-slate-400 dark:data-[state=active]:border-indigo-400 dark:data-[state=active]:bg-transparent dark:data-[state=active]:text-white";

const TABS: Array<{ value: StoreDetailTab; label: string }> = [
  { value: "overview", label: "Overview" },
  { value: "storefront", label: "Storefront" },
  { value: "sync", label: "Sync" },
  { value: "activity", label: "Activity" },
  { value: "details", label: "Details" },
];

export function StoreDetailTabs({ store, actions }: { store: AdminStoreDetail; actions: StoreActions }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user } = useAdminAuthStore();
  const canViewSync = checkHasPermission(user as never, "view_platform_health");
  const activeTab = resolveTab(searchParams?.get("tab"), canViewSync);
  const activeTriggerRef = useRef<HTMLButtonElement>(null);
  const [storefrontSeen, setStorefrontSeen] = useState(activeTab === "storefront");
  if (activeTab === "storefront" && !storefrontSeen) setStorefrontSeen(true);

  const syncState = canViewSync ? store.operational_metrics?.sync_state : undefined;

  useEffect(() => {
    activeTriggerRef.current?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [activeTab]);

  const handleTabChange = (value: string) => {
    const tab = resolveTab(value, canViewSync);
    const path = adminStoreDetailPath(store.id);
    router.replace(tab === "overview" ? path : `${path}&tab=${tab}`, { scroll: false });
  };

  return (
    <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full">
      <TabsList className="mb-6 h-auto w-full justify-start gap-5 overflow-x-auto sm:gap-8 rounded-none border-b border-slate-200 bg-transparent p-0 dark:border-slate-800">
        {TABS.filter((tab) => tab.value !== "sync" || canViewSync).map((tab) => (
          <TabsTrigger key={tab.value} value={tab.value} className={TRIGGER} ref={activeTab === tab.value ? activeTriggerRef : undefined}>
            {tab.label}
            {tab.value === "sync" && syncState?.badge && (
              <>
                {" "}
                <SyncBadge state={syncState} />
              </>
            )}
          </TabsTrigger>
        ))}
      </TabsList>

      <p role="status" aria-atomic="true" className="sr-only">
        {syncAnnouncement(syncState)}
      </p>

      <TabsContent value="overview" className="focus-visible:outline-none">
        <StoreOverviewTab store={store} actions={actions} />
      </TabsContent>

      <TabsContent
        value="storefront"
        forceMount={storefrontSeen || undefined}
        className="focus-visible:outline-none data-[state=inactive]:hidden"
      >
        {storefrontSeen ? <StoreStorefrontTab key={store.id} store={store} /> : null}
      </TabsContent>

      {canViewSync && (
        <TabsContent value="sync" className="focus-visible:outline-none">
          <StoreSyncTab store={store} />
        </TabsContent>
      )}

      <TabsContent value="activity" className="focus-visible:outline-none">
        <StoreActivityTab store={store} />
      </TabsContent>

      <TabsContent value="details" className="focus-visible:outline-none">
        <StoreDetailsTab store={store} actions={actions} />
      </TabsContent>
    </Tabs>
  );
}

"use client";

import { useStore } from "@/lib/context/store-context";
import { STOCK_ATTENTION_PERMISSIONS } from "@/lib/hooks/use-dashboard-attention";
import { useDashboardToday } from "@/lib/hooks/use-dashboard-today";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { DashboardActionCenterSlot } from "./dashboard-action-center-slot";
import { DashboardBranchesToday } from "./dashboard-branches-today";
import { DashboardNeedsAttention } from "./dashboard-needs-attention";
import { DashboardQuickActions } from "./dashboard-quick-actions";
import { DashboardRecentActivitySlot } from "./dashboard-recent-activity-slot";
import { DashboardSetupCard } from "./dashboard-setup-card";
import { DidYouKnowCard } from "./did-you-know-card";
import { OwnSalesToday } from "./own-sales-today";
import { DailyCloseCard, OwnTodayCards } from "./own-today-cards";
import { StoreTodayCards } from "./store-today-cards";

const PAGE = "flex flex-col gap-4 sm:gap-5 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:items-start lg:gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,25rem)]";
const COLUMN = "contents lg:flex lg:min-w-0 lg:flex-col lg:gap-5";

function StoreDashboard() {
  return (
    <div className={PAGE}>
      <div className={COLUMN}>
        <DashboardNeedsAttention scope="store" className="order-1 lg:order-none" />
        <div data-slot="recent-activity" className="order-5 min-w-0 lg:order-none">
          <DashboardRecentActivitySlot />
        </div>
      </div>
      <div className={COLUMN}>
        <DashboardQuickActions className="order-2 lg:order-none" />
        <div data-slot="tip" className="order-3 min-w-0 lg:order-none">
          <DidYouKnowCard />
        </div>
        <div data-slot="branches-today" className="order-4 min-w-0 empty:hidden lg:order-none">
          <DashboardBranchesToday />
        </div>
        <div data-slot="finish-setup" className="order-4 min-w-0 empty:hidden lg:order-none">
          <DashboardSetupCard />
        </div>
      </div>
      <div data-slot="action-center" className="order-6 min-w-0 empty:hidden lg:col-span-2">
        <DashboardActionCenterSlot />
      </div>
    </div>
  );
}

function StaffDashboard({ showQuickActions, showDailyClose }: { showQuickActions: boolean; showDailyClose: boolean }) {
  return (
    <div className={PAGE}>
      <div className={COLUMN}>
        <DashboardNeedsAttention scope="own" className="order-1 lg:order-none" />
        {showDailyClose && <DailyCloseCard className="order-2 flex lg:hidden" />}
        {showQuickActions && <DashboardQuickActions className="order-3 lg:order-none" />}
        <div data-slot="tip" className="order-5 min-w-0 lg:order-none">
          <DidYouKnowCard />
        </div>
      </div>
      <div className={COLUMN}>
        <OwnSalesToday className="order-4 lg:order-none" />
      </div>
    </div>
  );
}

export function DashboardOverview() {
  const { storeProfile } = useStore();
  const today = useDashboardToday();
  const canManageStock = useHasPermission(STOCK_ATTENTION_PERMISSIONS);
  const canSeeOwnDay = useHasPermission(["process_sales", "run_daily_close"]);
  const currency = storeProfile?.currency;
  const isStore = today.scope === "store";

  return (
    <div className="space-y-4 sm:space-y-5">
      <h1 className="sr-only">Dashboard{storeProfile?.name ? ` - ${storeProfile.name}` : ""}</h1>
      {isStore ? (
        <StoreTodayCards today={today} currency={currency} />
      ) : (
        <OwnTodayCards today={today} currency={currency} showDailyClose={canSeeOwnDay} />
      )}
      {isStore ? (
        <StoreDashboard />
      ) : (
        <StaffDashboard showQuickActions={canManageStock} showDailyClose={canSeeOwnDay} />
      )}
    </div>
  );
}

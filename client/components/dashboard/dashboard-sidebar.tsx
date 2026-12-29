"use client";

import { Fragment } from "react";
import { PendingOnlineOrdersChip } from "@/components/pos/online-orders-button";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { BrandLogo } from "@/components/ui/brand-logo";

import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useStore } from "@/lib/context/store-context";
import { useAuth } from "@/lib/context/auth-context";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { SyncIndicator } from "./sync-indicator";
import { UserNav } from "@/components/dashboard/user-nav";
import {
  LayoutDashboard,
  ShoppingCart,
  Users,
  BarChart3,
  Settings,
  Pill,
  Wallet,
  ChevronsLeft,
  ChevronsRight,
  Lock,
  PackagePlus,
  ClipboardPlus,
  Package,
  History,
} from "lucide-react";
import { useFeatureGate } from "@/lib/hooks/use-feature-gate";
import { useStockAttention } from "@/lib/hooks/use-stock-attention";
import { STOCK_ATTENTION_PERMISSIONS } from "@/lib/hooks/use-dashboard-attention";

interface DashboardSidebarProps {
  onOpenFeedback: () => void;
  collapsed: boolean;
  logicalCollapsed: boolean;
  onToggleCollapse: () => void;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onUserNavOpenChange?: (open: boolean) => void;
}

export function DashboardSidebar({
  onOpenFeedback,
  collapsed,
  logicalCollapsed,
  onToggleCollapse,
  onMouseEnter,
  onMouseLeave,
  onUserNavOpenChange,
}: DashboardSidebarProps) {
  const pathname = usePathname();
  const isPosRoute = pathname.startsWith("/pos");
  const { storeType } = useStore();
  const { isAdmin, canManageStockBatch } = useAuth();
  const canViewReports = useHasPermission("view_reports");
  const { currentTier } = useFeatureGate();

  const canSeeStock = useHasPermission(STOCK_ATTENTION_PERMISSIONS);
  const { badgeCount } = useStockAttention(canSeeStock);
  const actionableItemsCount = canSeeStock ? badgeCount : 0;

  const isLocked = (href: string) => {
    if (currentTier !== "free") return false;
    return ["/prescriptions", "/procurement", "/expenses"].includes(href);
  };

  const navigationItems = [
    { name: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
    {
      name: "Inventory",
      href: "/inventory",
      icon: storeType === "pharmacy" ? Pill : Package,
    },
    { name: "Point of Sale", href: "/pos", icon: ShoppingCart },
    ...(storeType === "pharmacy"
      ? [{ name: "Prescriptions", href: "/prescriptions", icon: ClipboardPlus }]
      : []),
    { name: "Customers", href: "/customers", icon: Users },
    ...(isAdmin || canManageStockBatch
      ? [
          {
            name: "Procurement",
            href: "/procurement",
            icon: PackagePlus,
          },
          { name: "Expenses", href: "/expenses", icon: Wallet },
          { name: "Reports", href: "/reports", icon: BarChart3 },
          { name: "Activity Log", href: "/activity-log", icon: History },
        ]
      : [
          { name: "Expenses", href: "/expenses", icon: Wallet },
          {
            name: "Daily close",
            href: canViewReports ? "/reports?tab=daily_close" : "/my-day",
            icon: BarChart3,
          },
        ]),
  ];

  const allItems = navigationItems;

  /** Shared nav link renderer; collapses to icon + tooltip when sidebar is narrow */
  const renderNavItem = ({
    href,
    icon: Icon,
    name,
  }: {
    href: string;
    icon: React.ElementType;
    name: string;
  }) => {
    const isActive = pathname.startsWith(href.split("?")[0]);
    const locked = isLocked(href);
    const link = (
      <Link
        href={href}
        id={`tour-nav${href.replace(/\//g, "-")}`}
        className={cn(
          "flex items-center justify-between gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-all duration-200",
          collapsed ? "justify-center px-2" : "",
          isActive
            ? "bg-primary text-primary-foreground shadow-lg shadow-primary/20 cursor-default"
            : locked
              ? "text-sidebar-foreground/40 hover:text-sidebar-foreground/60 cursor-not-allowed"
              : "text-sidebar-foreground hover:bg-primary/50 hover:text-primary-foreground",
        )}
      >
        <div className="flex items-center gap-3 truncate">
          <span className="relative shrink-0">
            <Icon className="h-[18px] w-[18px] shrink-0" />
            {collapsed && name === "Inventory" && actionableItemsCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-destructive ring-2 ring-sidebar" />
            )}
            {collapsed && href === "/pos" && <PendingOnlineOrdersChip dotOnly />}
          </span>
          {!collapsed && (
            <span className="truncate transition-all duration-200">{name}</span>
          )}
        </div>
        {!collapsed && (
          <div className="flex items-center gap-2">
            {href === "/pos" && <PendingOnlineOrdersChip />}
            {name === "Inventory" && actionableItemsCount > 0 && (
              <span className="bg-destructive text-destructive-foreground text-[10px] font-bold px-1.5 py-0.5 rounded-full leading-none">
                {actionableItemsCount}
              </span>
            )}
            {locked && (
              <Lock className="h-3 w-3 text-sidebar-foreground/40 shrink-0" />
            )}
          </div>
        )}
      </Link>
    );

    const unTouredTooltips: Record<string, string> = {
      "/prescriptions": "Manage prescription queues and fulfillments",
      "/procurement": "Manage purchase orders and vendor relations",
      "/expenses": "Track store expenses and cash flow",
      "/reports": "View detailed analytics and performance reports",
    };

    const extraTooltip = !collapsed && unTouredTooltips[href];

    if (collapsed || extraTooltip) {
      return (
        <Tooltip>
          <TooltipTrigger asChild>{link}</TooltipTrigger>
          <TooltipContent
            side="right"
            className={
              collapsed ? "font-medium text-xs" : "font-semibold text-xs ml-2"
            }
          >
            {!!collapsed && (
              <>
                {name} {!!locked && "🔒"}
                {!locked && ""}
              </>
            )}
            {!collapsed && extraTooltip}
          </TooltipContent>
        </Tooltip>
      );
    }

    return link;
  };

  return (
    <TooltipProvider>
      <>
        {/* Sidebar */}
        <div
          onMouseEnter={onMouseEnter}
          onMouseLeave={onMouseLeave}
          className={cn(
            "hidden lg:flex fixed inset-y-0 left-0 z-50 bg-sidebar border-r border-sidebar-border transition-all duration-300 ease-in-out flex-col",
            collapsed ? "w-[68px]" : "w-48",
          )}
          style={{
            top: "var(--tauri-top, env(safe-area-inset-top, 0px))",
            bottom: "var(--tauri-bottom, env(safe-area-inset-bottom, 0px))",
          }}
        >
          {/* Logo header */}
          <div
            className={cn(
              "flex items-center h-16 transition-all duration-300 overflow-hidden",
              collapsed ? "px-3 justify-center" : "px-5 gap-3",
            )}
          >
            {collapsed && (
              <BrandLogo
                src="/logo-icon.png"
                alt="Logo"
                width={32}
                height={32}
              />
            )}
            {!collapsed && (
              <BrandLogo
                src="/logo.png"
                alt="Logo"
                width={124}
                height={32}
                className="transition-all duration-300"
              />
            )}
          </div>

          {/* Nav */}
          <nav
            className={cn(
              "flex-1 py-5 pt-3 space-y-1 overflow-y-auto overflow-x-hidden",
              collapsed ? "px-2" : "px-3",
            )}
          >
            {allItems.map((item) => (
              <Fragment key={item.name}>
                {renderNavItem({ href: item.href, icon: item.icon, name: item.name })}
              </Fragment>
            ))}

            {(isAdmin || canManageStockBatch) && (
              renderNavItem({ href: "/settings", icon: Settings, name: "Settings" })
            )}

            {/* Collapse toggle: only on desktop. Hidden on POS since the
                sidebar is force-collapsed there and can't be expanded. */}
            {!isPosRoute && (
              <div className="pt-2 hidden lg:block">
                <Tooltip delayDuration={100}>
                  <TooltipTrigger asChild>
                    <button
                      id="tour-nav-collapse"
                      onClick={onToggleCollapse}
                      className={cn(
                        "w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-all duration-200 cursor-pointer text-muted-foreground hover:bg-muted hover:text-foreground",
                        collapsed ? "justify-center px-2" : "",
                      )}
                    >
                      <CollapseButtonContent
                        logicalCollapsed={logicalCollapsed}
                        collapsed={collapsed}
                      />
                    </button>
                  </TooltipTrigger>
                  {logicalCollapsed && (
                    <TooltipContent
                      side="right"
                      className="font-medium text-xs"
                    >
                      Expand sidebar
                    </TooltipContent>
                  )}
                </Tooltip>
              </div>
            )}
          </nav>

          {/* Footer Area */}
          <div className="bg-sidebar flex flex-col pt-2 pb-2 px-2 gap-0.5">
            <SyncIndicator collapsed={collapsed} />
            <div className="flex justify-center item-center w-full">
              <UserNav
                showDetails={!collapsed}
                onOpenFeedback={onOpenFeedback}
                onOpenChange={onUserNavOpenChange}
              />
            </div>
          </div>
        </div>
      </>
    </TooltipProvider>
  );
}

function CollapseButtonContent({
  logicalCollapsed,
  collapsed,
}: {
  logicalCollapsed: boolean;
  collapsed: boolean;
}) {
  if (!logicalCollapsed) {
    return (
      <>
        <ChevronsLeft className="h-[18px] w-[18px] shrink-0" />
        <span className="truncate text-xs">Collapse sidebar</span>
      </>
    );
  }

  if (collapsed) {
    return <ChevronsRight className="h-[18px] w-[18px] shrink-0" />;
  }

  return (
    <>
      <ChevronsRight className="h-[18px] w-[18px] shrink-0" />
      <span className="truncate text-xs">Pin sidebar open</span>
    </>
  );
}

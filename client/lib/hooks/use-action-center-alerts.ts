import React, { useMemo } from "react";
import { useAuth } from "@/lib/context/auth-context";
import { useStore } from "@/lib/context/store-context";
import { useQuery } from "@tanstack/react-query";
import { getStaffCount } from "@/lib/db/queries/auth";
import { checkLicenseStatus } from "@/lib/licensing/licensing-manager";
import { useWidgetPinPrompt } from "@/lib/hooks/use-widget-pin-prompt";
import {
  CloudOff,
  UserPlus,
  Settings,
  ShieldAlert,
  AlertOctagon,
  LayoutGrid,
  PackageCheck,
} from "lucide-react";
import { pluralize } from "@/lib/utils";
import { capitalizeWords } from "@/lib/hooks/use-uppercase-display";
import { queryKeys } from "@/lib/query-keys";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { ACCOUNT_MANAGER_ROUTE } from "@/lib/constants/settings-tabs";

export type AlertPriority = "critical" | "warning" | "info" | "success";

export interface AlertItem {
  id: string;
  title: string;
  description: string;
  icon: React.ElementType;
  priority: AlertPriority;
  actionLabel: string;
  // Exactly one of these is set: actionRoute navigates, onAction runs a
  // handler in place (e.g. triggering a native prompt) instead.
  actionRoute?: string;
  onAction?: () => void;
}

const renewAction = (canManageBilling: boolean) =>
  canManageBilling
    ? { actionLabel: "Renew Now", actionRoute: "/settings/billing" }
    : { actionLabel: "Contact account manager", actionRoute: ACCOUNT_MANAGER_ROUTE };

export function useActionCenterAlerts(
  oversoldCount: number,
  oversoldProduct?: string,
  owedCount = 0,
  owedProduct?: string,
) {
  const { isAuthenticated, isAdmin } = useAuth();
  const { storeProfile } = useStore();
  const canManageBilling = useHasPermission("manage_billing");
  const { showWidgetPrompt, promptPinWidget } = useWidgetPinPrompt();

  const { data: staffCountData } = useQuery({
    ...queryKeys.staff.count(),
    queryFn: () => getStaffCount(),
  });

  const { data: licenseStatus, dataUpdatedAt: licenseCheckedAt } = useQuery({
    ...queryKeys.licensing.status(),
    queryFn: () => checkLicenseStatus(),
    refetchInterval: 5 * 60 * 1000, // 5 mins
  });

  const staffCount = staffCountData || 0;

  const alerts = useMemo(() => {
    const items: AlertItem[] = [];

    if (isAdmin) {
      if (!isAuthenticated) {
        items.push({
          id: "cloud-sync",
          title: "No Cloud Account",
          description: "Enable backups and remote sync.",
          icon: CloudOff,
          priority: "critical",
          actionLabel: "Link Account",
          actionRoute: "/settings/cloud",
        });
      }

      if (licenseStatus && licenseStatus.tier !== "free") {
        if (!licenseStatus.isValid) {
          items.push({
            id: "subscription-expired",
            title: "Subscription Expired",
            description: "Renew to continue syncing your data.",
            icon: ShieldAlert,
            priority: "critical",
            ...renewAction(canManageBilling),
          });
        } else if (licenseStatus.expiryDate) {
          const daysLeft = Math.floor(
            (new Date(licenseStatus.expiryDate).getTime() - licenseCheckedAt) /
              (1000 * 60 * 60 * 24),
          );
          if (!licenseStatus.isTrial && daysLeft < 7) {
            items.push({
              id: "subscription-expiring",
              title: `Expiring (${daysLeft} Days Left)`,
              description: "Renew to ensure uninterrupted cloud access.",
              icon: ShieldAlert,
              priority: "warning",
              ...renewAction(canManageBilling),
            });
          }
        }
      }

      if (staffCount === 0) {
        items.push({
          id: "no-staff",
          title: "No Staff Accounts",
          description: "Create staff PINs for POS access.",
          icon: UserPlus,
          priority: "critical",
          actionLabel: "Create Staff",
          actionRoute: "/settings/staff",
        });
      }

      if (!storeProfile) {
        items.push({
          id: "profile-missing",
          title: `Store Setup Required`,
          description: "Configure business details.",
          icon: Settings,
          priority: "critical",
          actionLabel: "Setup Now",
          actionRoute: "/settings/business-info",
        });
      }

      if (oversoldCount > 0) {
        const allowSellAtZero = !!storeProfile?.allow_sale_without_stock;
        const formattedProduct = oversoldProduct
          ? capitalizeWords(oversoldProduct)
          : undefined;
        items.push({
          id: "oversold",
          actionRoute: "/inventory/catalog?status=out_of_stock",
          title: `${oversoldCount} ${pluralize(oversoldCount, "Item")} ${allowSellAtZero ? "Oversold" : "Sold Out"}`,
          description:
            oversoldCount === 1 && formattedProduct
              ? `${formattedProduct} — stock floored at zero.`
              : "Stock floored at zero — reconcile now.",
          icon: AlertOctagon,
          priority: "critical",
          actionLabel: "Reconcile Now",
        });
      }

      if (owedCount > 0) {
        items.push({
          id: "owed-units",
          title: `${owedCount} ${pluralize(owedCount, "Product")} Owed`,
          description:
            owedCount === 1 && owedProduct
              ? `${owedProduct} — receive stock to settle.`
              : "Sold before stock received. Receive delivery to settle.",
          icon: PackageCheck,
          priority: "warning",
          actionLabel: "View Catalog",
          actionRoute: "/inventory/catalog?status=stock_owed",
        });
      }

      if (showWidgetPrompt && isAuthenticated) {
        items.push({
          id: "add-widget",
          title: "Add Home Screen Widget",
          description: "See today's sales at a glance.",
          icon: LayoutGrid,
          priority: "info",
          actionLabel: "Add Widget",
          onAction: promptPinWidget,
        });
      }
    }

    const priorityWeights = { critical: 3, warning: 2, info: 1, success: 0 };
    return items.sort(
      (a, b) => priorityWeights[b.priority] - priorityWeights[a.priority],
    );
  }, [
    isAuthenticated,
    isAdmin,
    staffCount,
    storeProfile,
    oversoldCount,
    oversoldProduct,
    owedCount,
    owedProduct,
    licenseStatus,
    licenseCheckedAt,
    canManageBilling,
    showWidgetPrompt,
    promptPinWidget,
  ]);

  return alerts;
}

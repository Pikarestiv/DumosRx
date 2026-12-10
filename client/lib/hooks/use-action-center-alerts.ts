import React, { useMemo } from "react";
import { useAuth } from "@/lib/context/auth-context";
import { useStore } from "@/lib/context/store-context";
import { normalizeStoreType } from "@/lib/constants/store-types";
import { getBusinessProfileCompleteness } from "@/lib/business-profile-completeness";
import { useQuery } from "@tanstack/react-query";
import { getStaffCount } from "@/lib/db/queries/auth";
import { getSyncQueueCount } from "@/lib/db/queries/setup";
import { checkLicenseStatus } from "@/lib/licensing/licensing-manager";
import { addSyncQueueChangeListener, isTauri } from "@/lib/db/core";
import { isStandalonePwa } from "@/lib/utils/platform";
import { useWidgetPinPrompt } from "@/lib/hooks/use-widget-pin-prompt";
import {
  CloudOff,
  UserPlus,
  Settings,
  PackageX,
  Clock,
  RefreshCw,
  ShieldAlert,
  AlertOctagon,
  LayoutGrid,
  PackageCheck,
} from "lucide-react";
import { pluralize } from "@/lib/utils";
import { capitalizeWords } from "@/lib/hooks/use-uppercase-display";
import { queryKeys } from "@/lib/query-keys";
import { usePayablesDue } from "@/lib/hooks/use-payables-due";
import { buildPayableAlerts } from "@/lib/hooks/payable-alerts";
import { buildDesktopDownloadAlert, buildGetTheAppAlert } from "@/lib/hooks/get-the-app-alert";
import { SHOW_DESKTOP_DOWNLOAD_CARD } from "@/lib/constants/action-center-flags";
import { useInstallPrompt } from "@/lib/hooks/use-install-prompt";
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
  expiringCount: number,
  lowStockCount: number,
  missingExpiryCount: number,
  oversoldCount: number,
  oversoldProduct?: string,
  owedCount = 0,
  owedProduct?: string,
  onOpenProfileChecklist?: () => void,
) {
  const { isAuthenticated, isAdmin, user } = useAuth();
  const { storeProfile } = useStore();
  const canManageBilling = useHasPermission("manage_billing");
  const isStoreOwner = user?.role === "store_owner";
  const { showWidgetPrompt, promptPinWidget } = useWidgetPinPrompt();
  const payablesDue = usePayablesDue();
  const { canInstall, promptInstall } = useInstallPrompt();

  const { data: staffCountData } = useQuery({
    ...queryKeys.staff.count(),
    queryFn: () => getStaffCount(),
  });

  const { data: pendingCountData, refetch: refetchPendingCount } = useQuery({
    ...queryKeys.sync.queueCount(),
    queryFn: () => getSyncQueueCount(),
    // Must match SyncIndicator's interval on this shared key: the shortest
    // one registered wins app-wide (see A-18 in docs/FIXED_BUGS.md).
    refetchInterval: 30000,
  });

  React.useEffect(() => {
    return addSyncQueueChangeListener(() => {
      void refetchPendingCount();
    });
  }, [refetchPendingCount]);

  const { data: licenseStatus, dataUpdatedAt: licenseCheckedAt } = useQuery({
    ...queryKeys.licensing.status(),
    queryFn: () => checkLicenseStatus(),
    refetchInterval: 5 * 60 * 1000, // 5 mins
  });

  const staffCount = staffCountData || 0;
  const pendingSyncCount = pendingCountData || 0;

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

      if (
        licenseStatus &&
        (licenseStatus.tier !== "free" || licenseStatus.isTrial)
      ) {
        if (!licenseStatus.isValid && licenseStatus.tier !== "free") {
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
          const isTrial = licenseStatus.isTrial;
          if (isTrial || (daysLeft < 7 && licenseStatus.tier !== "free")) {
            items.push({
              id: "subscription-expiring",
              title: isTrial
                ? `Trial (${daysLeft} Days Left)`
                : `Expiring (${daysLeft} Days Left)`,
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

      if (storeProfile) {
        const { percentage } = getBusinessProfileCompleteness(
          storeProfile,
          normalizeStoreType(storeProfile.store_type),
        );

        if (percentage < 100) {
          items.push({
            id: "profile-incomplete",
            title: `Profile ${percentage}% Complete`,
            description: "Ensure professional receipts.",
            icon: Settings,
            priority: "info",
            actionLabel: "Complete Now",
            actionRoute: onOpenProfileChecklist ? undefined : "/settings/business-info",
            onAction: onOpenProfileChecklist,
          });
        }
      } else {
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

      if (expiringCount > 0) {
        items.push({
          id: "expiring-soon",
          title: `${expiringCount} ${pluralize(expiringCount, "Item")} Expiring`,
          description: "Discount or remove items.",
          icon: Clock,
          priority: "warning",
          actionLabel: "Check Now",
          actionRoute: "/inventory/catalog?status=expiring_soon",
        });
      }

      if (lowStockCount > 0) {
        items.push({
          id: "low-stock",
          title: `${lowStockCount} ${pluralize(lowStockCount, "Item")} Low Stock`,
          description: "Below designated reorder level.",
          icon: PackageX,
          priority: "warning",
          actionLabel: "View Needs",
          actionRoute: "/inventory/catalog?status=low_stock",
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

      items.push(...buildPayableAlerts(payablesDue, storeProfile?.currency));

      if (missingExpiryCount > 0) {
        items.push({
          id: "missing-expiry",
          title: `${missingExpiryCount} ${pluralize(missingExpiryCount, "Batch", "Batches")} Missing Expiry`,
          description: "Update to maintain safety net.",
          icon: Clock,
          priority: "warning",
          actionLabel: "Update Now",
          actionRoute: "/inventory/catalog?status=missing_expiry",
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

      if (isStoreOwner && !isTauri() && !isStandalonePwa()) {
        items.push(buildGetTheAppAlert(canInstall, promptInstall));
        const desktopDownload = buildDesktopDownloadAlert(SHOW_DESKTOP_DOWNLOAD_CARD);
        if (desktopDownload) items.push(desktopDownload);
      }

      if (pendingSyncCount > 0) {
        items.push({
          id: "pending-sync",
          title: `${pendingSyncCount} ${pluralize(pendingSyncCount, "Change")} Unsynced`,
          description: "Sync to cloud to backup safely.",
          icon: RefreshCw,
          priority: "warning", // or info depending on severity
          actionLabel: "Sync Status",
          actionRoute: "/settings/diagnostics",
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
    isStoreOwner,
    staffCount,
    pendingSyncCount,
    storeProfile,
    expiringCount,
    lowStockCount,
    missingExpiryCount,
    oversoldCount,
    oversoldProduct,
    owedCount,
    owedProduct,
    payablesDue,
    licenseStatus,
    licenseCheckedAt,
    canManageBilling,
    showWidgetPrompt,
    promptPinWidget,
    onOpenProfileChecklist,
    canInstall,
    promptInstall,
  ]);

  return alerts;
}

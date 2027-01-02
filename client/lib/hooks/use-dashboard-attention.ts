"use client";

import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/context/auth-context";
import { useStore } from "@/lib/context/store-context";
import { getHeldTransactions } from "@/lib/db/queries/held-transactions";
import { getOversoldAlerts } from "@/lib/db/queries/inventory-alerts";
import { checkLicenseStatus } from "@/lib/licensing/licensing-manager";
import { useOutstandingBackorders } from "@/lib/hooks/use-outstanding-backorders";
import { RECENT_SALES_DAYS, type AttentionProduct } from "@/lib/db/queries/stock-attention";
import { formatPendingBadge, usePendingOnlineOrdersQuery } from "@/lib/hooks/use-online-orders";
import { useFeatureGate } from "@/lib/hooks/use-feature-gate";
import { usePayablesDue } from "@/lib/hooks/use-payables-due";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { usePurchaseOrderViewerId } from "@/lib/hooks/use-purchase-orders";
import { useStockAttention } from "@/lib/hooks/use-stock-attention";
import { useDisplayName } from "@/lib/hooks/use-uppercase-display";
import { queryKeys } from "@/lib/query-keys";
import { formatCurrency, formatMetricCurrency } from "@/lib/utils";
import { formatDateSafe } from "@/lib/utils/date-utils";
import { buildPlanAttention } from "@/lib/utils/dashboard-plan-attention";
import { buildTrialSetupRow, readSetupHiddenAt } from "@/lib/utils/dashboard-setup";
import { expiringFirstLine } from "@/lib/utils/needs-attention-text";
import { PAYABLE_DUE_SOON_DAYS } from "@/lib/utils/payables";

export type AttentionKind =
  | "planExpired"
  | "planEnding"
  | "oversold"
  | "owed"
  | "expired"
  | "payablesOverdue"
  | "payablesDueSoon"
  | "online"
  | "outOfStock"
  | "expiring"
  | "lowStock"
  | "overStock"
  | "parked";

export interface AttentionRow {
  kind: AttentionKind;
  count: number;
  title: string;
  detail: string;
  action: string;
  href?: string;
}

export const STOCK_ATTENTION_PERMISSIONS = ["view_reports", "manage_products", "adjust_stock_counts", "manage_purchase_orders"];
export const PROCUREMENT_PAGE_PERMISSIONS = ["manage_staff", "manage_products"];

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);

function namesLine(products: AttentionProduct[], displayName: (name: string) => string): string {
  const names = products.slice(0, 2).map((p) => displayName(p.name));
  const rest = products.length - names.length;
  if (rest > 0) return `${names.join(", ")} and ${rest} more.`;
  return `${names.join(" and ")}.`;
}

const earliest = (dates: string[]) => dates.reduce<string | null>((min, d) => (min === null || d < min ? d : min), null);

export function useDashboardAttention(scope: "store" | "own"): { rows: AttentionRow[]; loading: boolean } {
  const { user } = useAuth();
  const { storeProfile } = useStore();
  const displayName = useDisplayName();
  const showAccount = useHasPermission("manage_staff") && scope === "store";
  const canManageBilling = useHasPermission("manage_billing");
  const canSeeStock = useHasPermission(STOCK_ATTENTION_PERMISSIONS);
  const canSeeCost = useHasPermission("view_cost_fields");
  const canPark = useHasPermission("hold_sales");
  const showParked = scope === "own" && canPark;
  const canOpenProcurement = useHasPermission(PROCUREMENT_PAGE_PERMISSIONS);
  const { canUseProcurement } = useFeatureGate();
  const showPayables = canOpenProcurement && canUseProcurement;
  const payables = usePayablesDue(usePurchaseOrderViewerId(), showPayables);
  const { attention, expiryDays, loading } = useStockAttention(canSeeStock);
  const online = usePendingOnlineOrdersQuery();
  const { data: parked = [] } = useQuery({
    ...queryKeys.heldTransactions.all(),
    queryFn: () => getHeldTransactions(),
    enabled: showParked,
  });
  const { data: oversold = [] } = useQuery({
    ...queryKeys.stockBatches.oversoldAlerts(),
    queryFn: () => getOversoldAlerts(),
    enabled: showAccount,
  });
  const owed = useOutstandingBackorders(undefined, showAccount);
  const { data: license } = useQuery({
    ...queryKeys.licensing.status(),
    queryFn: () => checkLicenseStatus(),
    enabled: showAccount,
  });

  const money = (amount: number) => formatMetricCurrency(amount, storeProfile?.currency);
  const time = (iso: string | null) => formatDateSafe(iso, "HH:mm", "");
  const rows: AttentionRow[] = [];
  const now = new Date();
  const plan = showAccount
    ? buildPlanAttention({
        now,
        license,
        canManageBilling,
        setupShowsTrial: !!buildTrialSetupRow({ now, canManageBilling, trial: license, hiddenAt: readSetupHiddenAt(user?.id ?? "") }),
      })
    : null;
  if (plan?.kind === "planExpired") rows.push({ ...plan, count: 1 });

  if (showAccount && oversold.length > 0) {
    const n = oversold.length;
    rows.push({
      kind: "oversold",
      count: n,
      title: `${n} ${plural(n, "item", "items")} ${storeProfile?.allow_sale_without_stock ? "oversold" : "sold out"}`,
      detail: n === 1 && oversold[0].product ? `${displayName(oversold[0].product)} has stock floored at zero.` : "Stock floored at zero. Reconcile it now.",
      action: "Reconcile",
      href: "/inventory/catalog?status=out_of_stock",
    });
  }

  if (canSeeStock && attention) {
    const n = attention.expired.products.length;
    const cost = canSeeCost && attention.expired.value > 0 ? `Worth ${money(attention.expired.value)} at cost. ` : "";
    rows.push({
      kind: "expired",
      count: n,
      title: `${n} ${plural(n, "product has", "products have")} expired stock`,
      detail: `${cost || namesLine(attention.expired.products, displayName) + " "}Take ${plural(attention.expired.batchCount, "it", "them")} off the shelf.`,
      action: "Review",
      href: "/inventory/catalog?status=expired",
    });
  }

  if (showPayables && payables) {
    const n = payables.overdueCount;
    rows.push({
      kind: "payablesOverdue",
      count: n,
      title: `${n} supplier ${plural(n, "payment", "payments")} overdue`,
      detail: `${formatCurrency(payables.overdueTotal, storeProfile?.currency)} outstanding past its due date.`,
      action: "View orders",
      href: "/procurement?status=overdue",
    });
  }

  if (online.allowed && online.isOnline && online.pendingCount > 0) {
    const oldest = earliest(online.pending.map((o) => o.created_at));
    rows.push({
      kind: "online",
      count: online.pendingCount,
      title: `${formatPendingBadge(online.pendingCount, online.hasMore)} online ${plural(online.pendingCount, "order", "orders")} to pack`,
      detail: oldest ? `The oldest came in at ${time(oldest)}.` : "Waiting to be packed.",
      action: "Open orders",
    });
  }

  if (showParked) {
    const oldest = earliest(parked.map((p) => p.created_at));
    const total = parked.reduce((sum, p) => sum + (Number(p.total_amount) || 0), 0);
    rows.push({
      kind: "parked",
      count: parked.length,
      title: `${parked.length} parked ${plural(parked.length, "sale", "sales")}`,
      detail: parked.length === 1 ? `${money(total)}, parked at ${time(oldest)}.` : `${money(total)} in all. The oldest was parked at ${time(oldest)}.`,
      action: "Open",
      href: "/pos?action=held",
    });
  }

  if (canSeeStock && attention) {
    const out = attention.outOfStock.products;
    rows.push({
      kind: "outOfStock",
      count: out.length,
      title: `${out.length} ${plural(out.length, "item you sell often is", "items you sell often are")} out of stock`,
      detail: namesLine(out, displayName),
      action: "Reorder",
      href: "/inventory/catalog?status=sold_out_of_stock",
    });
  }

  if (showPayables && payables) {
    const n = payables.dueSoonCount;
    rows.push({
      kind: "payablesDueSoon",
      count: n,
      title: `${n} supplier ${plural(n, "payment", "payments")} due within ${PAYABLE_DUE_SOON_DAYS} days`,
      detail: `${formatCurrency(payables.dueSoonTotal, storeProfile?.currency)} outstanding.`,
      action: "View orders",
      href: "/procurement?status=due-soon",
    });
  }

  if (plan?.kind === "planEnding") rows.push({ ...plan, count: 1 });

  if (showAccount && owed.length > 0) {
    const n = owed.length;
    rows.push({
      kind: "owed",
      count: n,
      title: `${n} ${plural(n, "product is", "products are")} owed to customers`,
      detail: n === 1 ? `${owed[0].productName}. Receive stock to settle it.` : "Sold before stock arrived. Receive the delivery to settle them.",
      action: "See list",
      href: "/inventory/catalog?status=stock_owed",
    });
  }

  if (canSeeStock && attention) {
    const expiring = attention.expiring;
    const n = expiring.products.length;
    const first = expiringFirstLine(expiring.nearestProduct && displayName(expiring.nearestProduct), expiring.nearestExpiry);
    rows.push({
      kind: "expiring",
      count: n,
      title: `${n} ${plural(n, "product has", "products have")} stock expiring within ${expiryDays} days`,
      detail: first ?? namesLine(expiring.products, displayName),
      action: "See list",
      href: "/inventory/catalog?status=expiring_soon",
    });
    const low = attention.lowStock.products;
    const unsold = attention.lowStock.unsoldCount;
    rows.push({
      kind: "lowStock",
      count: low.length,
      title: `${low.length} ${plural(low.length, "item you sell often is", "items you sell often are")} running low`,
      detail: `${namesLine(low, displayName)}${unsold > 0 ? ` Plus ${unsold} more below reorder level not sold in ${RECENT_SALES_DAYS} days.` : ""}`,
      action: "See list",
      href: "/inventory/catalog?status=sold_low_stock",
    });
    const over = attention.overStock.products;
    rows.push({
      kind: "overStock",
      count: over.length,
      title: `${over.length} ${plural(over.length, "item is", "items are")} above ${plural(over.length, "its", "their")} maximum stock`,
      detail: namesLine(over, displayName),
      action: "See list",
      href: "/inventory/catalog?status=over_stock",
    });
  }

  return { rows: rows.filter((row) => row.count > 0), loading: canSeeStock && loading };
}

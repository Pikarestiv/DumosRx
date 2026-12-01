import { hasPermission } from "@/lib/hooks/use-permissions";

export interface FeatureGateSnapshot {
  canUseProformaQuotes: boolean;
  canUseAuditMode: boolean;
  canUseAdvancedReports: boolean;
  canUseProcurement: boolean;
  canAccessLoyaltyProgramPlan: boolean;
  canUseEcommerce: boolean;
  canCreateCustomPermissionGroups: boolean;
  canManageMultiStore: boolean;
}

export interface DidYouKnowTipDefinition {
  id: string;
  title: string;
  description: string;
  permission: string | string[];
  pharmacyOnly?: boolean;
  href?: string;
  actionLabel?: string;
  gate?: {
    key: keyof FeatureGateSnapshot;
    planLabel: string;
  };
}

export interface ResolvedDidYouKnowTip extends DidYouKnowTipDefinition {
  isPlanLocked: boolean;
  planBadge: string | null;
}

export const DID_YOU_KNOW_TIPS: readonly DidYouKnowTipDefinition[] = [
  {
    id: "hold-resume-sales",
    title: "Hold a cart and serve the next customer",
    description:
      "Park an in-progress checkout in one tap from the POS cart when a shopper steps aside, then resume it later with every item intact.",
    permission: "hold_sales",
    href: "/pos",
    actionLabel: "Open POS",
  },
  {
    id: "pos-proforma-quotes",
    title: "Send printable Proforma Quotes before payment",
    description:
      "Build a cart at the POS and click Preview Quote to print or share an itemized price estimate without deducting stock.",
    permission: "process_sales",
    href: "/pos",
    actionLabel: "Try in POS",
    gate: {
      key: "canUseProformaQuotes",
      planLabel: "Pro & Enterprise",
    },
  },
  {
    id: "customer-requested-products",
    title: "Attach customer contacts to Requested Products",
    description:
      "Log out-of-stock requests right from POS with the shopper's name and phone number so your team gets prompted to call them once restocked.",
    permission: "process_sales",
    href: "/pos",
    actionLabel: "Go to POS",
  },
  {
    id: "blind-cycle-count",
    title: "Run Blind Counts & Scan-to-Jump in Stock Audits",
    description:
      "Toggle Blind Count to hide system quantities while staff count shelves, and scan any barcode to jump straight to its row.",
    permission: "perform_stock_audit",
    href: "/inventory/overview",
    actionLabel: "Open Inventory",
    gate: {
      key: "canUseAuditMode",
      planLabel: "Starter, Pro & Enterprise",
    },
  },
  {
    id: "multi-location-shelves",
    title: "Track products stored across multiple shelves",
    description:
      "List comma-separated locations on a product (e.g. Shelf A2, Back Store, Fridge 1) and filter by each location during Cycle Count.",
    permission: "manage_products",
    href: "/inventory/catalog",
    actionLabel: "View Catalog",
  },
  {
    id: "batch-cost-expiry-edit",
    title: "Fix batch cost, lot, or expiry typos in place",
    description:
      "Click the cost breakdown on any product or Cycle Count row to correct a batch's cost price, expiry date, or shelf with a full audit log.",
    permission: ["edit_batch_details", "view_cost_fields"],
    href: "/inventory/catalog",
    actionLabel: "View Catalog",
  },
  {
    id: "batch-recall-traceability",
    title: "Trace any batch or lot number to customers",
    description:
      "Look up a batch number to see remaining shelf units alongside every sale, receipt, and customer that received stock from that lot.",
    permission: "view_sales_history",
    href: "/inventory/overview",
    actionLabel: "Inspect Stock",
  },
  {
    id: "dead-stock-expiry-velocity",
    title: "Spot Dead Stock and batches expiring before sold",
    description:
      "See exact cash tied up in 30/60/90-day zero-sale items and batches whose 30-day sales pace won't clear before expiry.",
    permission: "view_reports",
    href: "/inventory/overview",
    actionLabel: "View Insights",
    gate: {
      key: "canUseAdvancedReports",
      planLabel: "Pro & Enterprise",
    },
  },
  {
    id: "po-supplier-price-history",
    title: "Compare supplier prices while raising a Purchase Order",
    description:
      "Purchase Order lines show what you last paid and which vendor offered a lower unit cost before you send the order.",
    permission: "manage_purchase_orders",
    href: "/procurement",
    actionLabel: "Open Procurement",
    gate: {
      key: "canUseProcurement",
      planLabel: "Starter, Pro & Enterprise",
    },
  },
  {
    id: "loyalty-points-rewards",
    title: "Reward repeat customers with Loyalty Points",
    description:
      "Automatically award points on qualifying purchases and let returning customers redeem points directly at checkout.",
    permission: "manage_loyalty",
    href: "/customers?tab=loyalty",
    actionLabel: "Configure Loyalty",
    gate: {
      key: "canAccessLoyaltyProgramPlan",
      planLabel: "Pro & Enterprise",
    },
  },
  {
    id: "online-storefront",
    title: "Publish live inventory to your Online Storefront",
    description:
      "Choose which products appear online, accept storefront orders, and keep stock synced with your counter.",
    permission: "manage_online_store",
    href: "/settings/store",
    actionLabel: "Storefront Settings",
    gate: {
      key: "canUseEcommerce",
      planLabel: "Pro & Enterprise",
    },
  },
  {
    id: "custom-permission-groups",
    title: "Tailor custom permission groups for each staff role",
    description:
      "Create custom permission groups so counters can audit stock or receive deliveries without viewing sensitive cost margins.",
    permission: "manage_roles_permissions",
    href: "/settings/staff",
    actionLabel: "Manage Roles",
    gate: {
      key: "canCreateCustomPermissionGroups",
      planLabel: "Pro & Enterprise",
    },
  },
];

export function selectVisibleDidYouKnowTips(params: {
  user: { role: string; id?: string } | null | undefined;
  permissionGroup: { permissions: string[]; userId?: string } | null | undefined;
  storeType?: string | null;
  gates: FeatureGateSnapshot;
}): ResolvedDidYouKnowTip[] {
  const { user, permissionGroup, storeType, gates } = params;
  if (!user || !user.role) return [];

  return DID_YOU_KNOW_TIPS.filter((tip) => {
    if (tip.pharmacyOnly && storeType !== "pharmacy") return false;
    return hasPermission(user, permissionGroup, tip.permission, "all");
  }).map((tip) => {
    const isPlanLocked = Boolean(tip.gate && !gates[tip.gate.key]);
    return {
      ...tip,
      isPlanLocked,
      planBadge: isPlanLocked && tip.gate ? `Available only on ${tip.gate.planLabel}` : null,
    };
  });
}

export function getInitialTipIndex(seedKey: string, count: number, now = new Date()): number {
  if (count <= 0) return 0;
  const daySeed = Math.floor(now.getTime() / 86_400_000);
  let hash = daySeed;
  for (let i = 0; i < seedKey.length; i += 1) {
    hash = (hash * 31 + seedKey.charCodeAt(i)) >>> 0;
  }
  return hash % count;
}

import type { PlanSource } from "./plan-receipts";

const paidFeatures = { cloud_sync: true, prescriptions: true, expenses: true };

export const LANDING_PLAN_DEFAULTS: PlanSource = {
  trial_days: 14,
  trial_plan: "pro",
  storefront_entitlements: {
    free: { storefront_enabled: false, max_online_products: null },
    starter: { storefront_enabled: false, max_online_products: 50 },
    pro: { storefront_enabled: true, max_online_products: 300 },
    enterprise: { storefront_enabled: true, max_online_products: null },
  },
  tiers: {
    free: {
      price_monthly: 0,
      price_yearly: 0,
      limits: { stores: 1, staff: 1, sync_interval: 0 },
      features: { cloud_sync: false, prescriptions: false, expenses: false, store_url: false, mobile_access: false },
    },
    starter: {
      price_monthly: 3000,
      price_yearly: 30000,
      limits: { stores: 1, staff: 3, sync_interval: 180 },
      features: { ...paidFeatures, store_url: false, mobile_access: false },
    },
    pro: {
      price_monthly: 8000,
      price_yearly: 80000,
      limits: { stores: 3, staff: 10, sync_interval: 30 },
      features: { ...paidFeatures, store_url: true, mobile_access: true },
    },
    enterprise: {
      price_monthly: 15000,
      price_yearly: 150000,
      limits: { stores: -1, staff: -1, sync_interval: 0 },
      features: { ...paidFeatures, store_url: true, mobile_app: true, mobile_access: true },
    },
  },
};

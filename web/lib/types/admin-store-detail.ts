import type { AdminBillingTransaction } from "./admin";

/** Payload of GET /admin/stores/{id}, the Store Details page's single-store
 * view. Kept out of admin.ts purely for that file's size budget. */
export interface AdminStorefrontEntitlements {
  allowed_presets: string[];
  custom_accent_colour: boolean;
  checkout_whatsapp: boolean;
  checkout_transfer_mobile_money: boolean;
  services_on_storefront: boolean;
  visitor_language_switch: boolean;
  owner_self_edit_look: boolean;
  max_online_products: number | null;
}

export interface AdminStoreDetailOwner {
  id: string;
  name: string;
  first_name?: string | null;
  last_name?: string | null;
  email: string;
  phone: string | null;
  role: string;
  status: string;
  last_login_human: string;
  joined_at: string | null;
  deletion_requested: boolean;
}

export interface AdminStoreProfileUpdate {
  name?: string;
  store_type?: string | null;
  address?: string | null;
  location?: string | null;
  phone?: string | null;
  email?: string | null;
  currency?: string;
  timezone?: string;
  vat_percentage?: number | null;
  pcn_license?: string | null;
  registration_number?: string | null;
}

export interface AdminStoreDetailSubscription {
  plan: string;
  status: string;
  is_trial: boolean;
  start_date: string | null;
  end_date: string | null;
  days_remaining: number | null;
  scheduled?: { plan: string; start_date: string; end_date: string } | null;
}

export interface AdminStoreDetailActivity {
  id: number | string;
  action: string;
  description: string | null;
  status: string | null;
  actor: string | null;
  at: string | null;
}

export interface AdminStoreBusinessMetrics {
  revenue_raw: number;
  revenue?: string;
  order_count: number;
  average_order_value: string;
  average_order_value_raw: number;
  active_days: number;
  days_since_registration: number;
  first_sale_at: string | null;
  last_sale_at: string | null;
  window_days: number;
  revenue_last_window: string;
  orders_last_window: number;
  /** null when the previous window had no revenue at all, which makes a
   * percentage change meaningless rather than infinite. */
  revenue_growth_pct: number | null;
  order_growth_pct: number | null;
  monthly_trend: Array<{ label: string; revenue: string; revenue_raw: number; orders: number }>;
}

export interface AdminStoreOperationalMetrics {
  staff_count: number;
  device_id: string | null;
  device_label: string | null;
  device_count: number;
  active_sessions: number;
  inventory: { products: number; categories: number; suppliers: number; customers: number };
  stock_value_raw: number;
  stock_value: string;
  stock_activity: {
    movements: number;
    movements_last_window: number;
    audits: number;
    audits_last_window: number;
    adjustments?: number;
    adjustments_last_window?: number;
  };
  last_active_at: string | null;
  last_active_human: string;
  last_active_by: string | null;
  activity_last_window: number;
  /** @deprecated */
  sync_health: string;
  sync_state?: AdminStoreSyncState;
}

export type AdminStoreSyncTone = "red" | "amber" | "neutral" | "green";

export interface AdminStoreSyncState {
  level: string;
  tone: AdminStoreSyncTone;
  label: string;
  badge: string | null;
  counts: Record<string, number>;
  contact_at: string | null;
  last_sync_at: string | null;
  table_check_blind_spot: boolean;
}

export interface AdminStoreOperatingStatus {
  key: "sync_failing" | "offline" | "setting_up" | "quiet" | "selling";
  label: string;
  contact_at: string | null;
  last_sale_at: string | null;
  stuck_changes: number;
  computed_at: string;
}

export interface AdminStoreOverviewFigure {
  count: number;
  amount?: number;
}

export interface AdminStoreOverview {
  timezone: string;
  as_of: string | null;
  today: AdminStoreOverviewFigure;
  last_30: AdminStoreOverviewFigure & { average?: number | null };
  all_time: AdminStoreOverviewFigure & { first_sale_at: string | null };
  stock_at_cost?: number;
  daily: Array<{ date: string; count: number }>;
  monthly: Array<{ month: string; count: number }>;
  count_change_pct: number | null;
}

export interface AdminStoreDetail {
  id: string;
  name: string;
  store_slug: string | null;
  store_type: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  location: string | null;
  currency: string;
  timezone: string;
  vat_percentage: number | string | null;
  pcn_license: string | null;
  registration_number: string | null;
  status: string;
  suspension_reason: string | null;
  is_demo: boolean;
  created_at: string | null;
  revenue?: string;
  owner: AdminStoreDetailOwner | null;
  owner_whatsapp?: string | null;
  subscription: AdminStoreDetailSubscription | null;
  on_trial?: boolean;
  plan_summary?: {
    name: string;
    state: string;
    is_trial: boolean;
    ends_at: string | null;
    paid_to?: string | null;
    billing_cycle?: "monthly" | "yearly" | null;
  };
  support_access?: { count: number; includes_viewer: boolean };
  billing_summary?: { paid_by_currency: Record<string, number> | []; payments_count: number };
  registered_at?: string | null;
  owner_store_count?: number;
  account_manager: { id: string; name: string; email: string } | null;
  account_manager_is_explicit: boolean;
  sync: {
    device_id: string | null;
    device_label: string | null;
    auto_sync_enabled: boolean;
    auto_sync_interval: number | null;
    last_sync_at: string | null;
    last_sync_human: string;
  };
  storefront: {
    online_store_enabled: boolean;
    opt_in_required?: boolean;
    opted_in_at?: string | null;
    opted_in_by?: "owner" | "admin" | "plan_change" | null;
    storefront_live?: boolean;
    store_slug: string | null;
    pending_rebuild: boolean;
    dirty_since: string | null;
    theme?: string;
    available_themes?: string[];
    owner_style_enabled?: boolean;
    locale?: string | null;
    enabled_locales?: string[] | null;
    accent?: string | null;
    tagline?: string | null;
    whatsapp?: string | null;
    pickup_minutes?: number | null;
    payment_instructions?: string | null;
    delivery_available?: boolean;
    delivery_note?: string | null;
    pay_on_delivery?: boolean;
    show_services?: boolean;
    brand_slug?: string | null;
    branch_slug?: string | null;
    opening_hours?: Record<string, { open: string; close: string } | null> | null;
    logo_url?: string | null;
    plan?: string;
    entitlements?: AdminStorefrontEntitlements;
    last_published_at?: string | null;
    transfer_bank_name?: string | null;
    transfer_account_number?: string | null;
    transfer_account_name?: string | null;
    transfer_note?: string | null;
  };
  payments: {
    paystack_connected: boolean;
    subaccount_code: string | null;
    bank_code: string | null;
    account_number_last4: string | null;
    require_payment_account: boolean;
    enabled_payment_methods: unknown;
  };
  is_archived: boolean;
  archived_at: string | null;
  deletion_reason: string | null;
  counts: {
    staff: number;
    products: number;
    customers: number;
    sales: number;
    stock_value: string;
  };
  /** Omitted entirely for a non-super_admin caller: both blocks carry money
   * figures, which only super_admin may see. */
  business_metrics?: AdminStoreBusinessMetrics;
  operational_metrics: AdminStoreOperationalMetrics;
  operating_status?: AdminStoreOperatingStatus;
  overview?: AdminStoreOverview;
  recent_transactions?: AdminBillingTransaction[];
  recent_activity: AdminStoreDetailActivity[];
}

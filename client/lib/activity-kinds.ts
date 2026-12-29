export type ActivityKind = "sale" | "stock" | "settings" | "signin" | "other";

const SIGN_IN_ACTIONS = ["LOGIN", "LOGOUT", "LOGIN_FAILED", "PIN_CHANGED", "PIN_RESET", "TILL_RELINK_CODE_ISSUED"];

const KIND_TABLES: Record<Exclude<ActivityKind, "signin" | "other">, string[]> = {
  sale: [
    "sales", "sale_items", "sale_item_batches", "sale_services", "returns", "return_items",
    "return_services", "held_transactions", "customer_payments",
  ],
  stock: [
    "products", "stock_batches", "stock_movements", "stock_audits", "purchase_orders",
    "purchase_order_items", "requested_products", "suppliers", "supplier_payments",
  ],
  settings: [
    "stores", "payment_accounts", "users", "permission_groups", "system_configs", "categories",
    "loyalty_tiers", "loyalty_redemption_options", "services",
  ],
};

export const ACTIVITY_KINDS: { value: ActivityKind; label: string; chipClass: string }[] = [
  { value: "sale", label: "Sale", chipClass: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300" },
  { value: "stock", label: "Stock", chipClass: "bg-orange-50 text-orange-800 dark:bg-orange-950/40 dark:text-orange-300" },
  { value: "settings", label: "Settings", chipClass: "bg-violet-50 text-violet-700 dark:bg-violet-950/40 dark:text-violet-300" },
  { value: "signin", label: "Sign-in", chipClass: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300" },
  { value: "other", label: "Other", chipClass: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400" },
];

export function activityKind(row: { action?: string | null; table_name?: string | null }): ActivityKind {
  if (SIGN_IN_ACTIONS.includes((row.action || "").toUpperCase())) return "signin";
  for (const kind of ["sale", "stock", "settings"] as const) {
    if (row.table_name && KIND_TABLES[kind].includes(row.table_name)) return kind;
  }
  return "other";
}

const placeholders = (values: string[]) => values.map(() => "?").join(", ");

/** A WHERE fragment (with its params) selecting audit_logs rows of one kind, matching activityKind(). */
export function activityKindCondition(kind: ActivityKind, alias = "al"): { sql: string; params: string[] } {
  const action = `UPPER(COALESCE(${alias}.action, ''))`;
  if (kind === "signin") return { sql: `${action} IN (${placeholders(SIGN_IN_ACTIONS)})`, params: SIGN_IN_ACTIONS };
  const notSignIn = `${action} NOT IN (${placeholders(SIGN_IN_ACTIONS)})`;
  if (kind === "other") {
    const mapped = Object.values(KIND_TABLES).flat();
    return {
      sql: `${notSignIn} AND (${alias}.table_name IS NULL OR ${alias}.table_name NOT IN (${placeholders(mapped)}))`,
      params: [...SIGN_IN_ACTIONS, ...mapped],
    };
  }
  const tables = KIND_TABLES[kind];
  return { sql: `${notSignIn} AND ${alias}.table_name IN (${placeholders(tables)})`, params: [...SIGN_IN_ACTIONS, ...tables] };
}

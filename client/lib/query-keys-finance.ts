import { resource } from "./query-key-resource";

export const expensesQueryKeys = {
  all: () => resource(["expenses"] as const, ["expenses"]),
  // One page of the ledger.
  // Rationale: docs/CLIENT_LIB_COMMENTS.md#query-keys-ts-L130
  page: (
    viewerId: string | undefined,
    limit: number,
    search: string | undefined,
    category: string | undefined,
    from?: string,
    to?: string,
  ) =>
    resource(
      [
        "expenses",
        "page",
        viewerId ?? "all",
        limit,
        search ?? "",
        category ?? "All",
        from ?? "",
        to ?? "",
      ] as const,
      ["expenses"],
    ),
  lifetimeTotal: (viewerId: string | undefined) =>
    resource(["expenses", "lifetimeTotal", viewerId ?? "all"] as const, [
      "expenses",
    ]),
  monthStats: (viewerId: string | undefined, from: string, to: string) =>
    resource(["expenses", "monthStats", viewerId ?? "all", from, to] as const, [
      "expenses",
    ]),
};

export const biQueryKeys = {
  metrics: (
    dateFilter: string,
    prevDateFilter: string,
    staffId?: string,
    paymentMethod?: string,
  ) =>
    resource(
      [
        "biMetrics",
        dateFilter,
        prevDateFilter,
        staffId,
        paymentMethod,
      ] as const,
      [
        "sales",
        "sale_items",
        "returns",
        "return_items",
        "expenses",
        "customers",
        "stock_batches",
      ],
    ),
  purchasePatterns: (
    dateFilter: string,
    staffId?: string,
    paymentMethod?: string,
  ) =>
    resource(
      ["purchasePatterns", dateFilter, staffId, paymentMethod] as const,
      ["sales", "sale_items", "products", "categories"],
    ),
  monthlySales: (
    dateFilter: string,
    staffId?: string,
    paymentMethod?: string,
  ) =>
    resource(
      ["advancedMonthlySalesData", dateFilter, staffId, paymentMethod] as const,
      ["sales", "returns", "expenses"],
    ),
  insight: (name: string, from: string, to: string) =>
    resource(["analyticsInsight", name, from, to] as const, ["sales", "returns", "customers", "users", "expenses", "products", "stock_batches"]),
  paymentBreakdown: (from: string, to: string, staffId?: string) =>
    resource(["paymentMethodBreakdown", from, to, staffId] as const, ["sales"]),
  dailySales: (from: string, to: string, staffId?: string, paymentMethod?: string) =>
    resource(["dailySalesTotals", from, to, staffId, paymentMethod] as const, ["sales"]),
  reportRows: (
    reportId: string,
    from: string | undefined,
    to: string | undefined,
    staffId: string | undefined,
    paymentMethod: string | undefined,
    canViewCost: boolean,
    uppercaseNames: boolean,
  ) =>
    resource(
      ["reportRows", reportId, from, to, staffId, paymentMethod, canViewCost, uppercaseNames] as const,
      [
        "sales",
        "sale_items",
        "returns",
        "return_items",
        "customers",
        "expenses",
        "stock_batches",
        "stock_movements",
        "products",
        "categories",
        "prescriptions",
        "prescription_items",
        "users",
      ],
    ),
};

export const dailyCloseQueryKeys = {
  summaries: (from: string, to: string) =>
    resource(["dailyCloseSummaries", from, to] as const, ["sales", "returns", "expenses", "users"]),
  data: (reportDate: string, userId?: string, withItems = true, until?: string) =>
    resource(["dailyCloseData", reportDate, userId ?? "all", withItems ? "items" : "sales", until ?? "day"] as const, [
      "sales",
      "sale_items",
      "returns",
      "return_items",
    ]),
  cashExpenses: (reportDate: string, userId?: string) =>
    resource(["dailyCloseCashExpenses", reportDate, userId ?? "all"] as const, ["expenses"]),
  dayExpenses: (reportDate: string) =>
    resource(["dailyCloseDayExpenses", reportDate] as const, ["expenses"]),
};

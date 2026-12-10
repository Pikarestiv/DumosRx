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
};

export const dailyCloseQueryKeys = {
  data: (reportDate: string) =>
    resource(["dailyCloseData", reportDate] as const, [
      "sales",
      "sale_items",
      "returns",
      "return_items",
    ]),
  cashExpenses: (reportDate: string) =>
    resource(["dailyCloseCashExpenses", reportDate] as const, ["expenses"]),
  dayExpenses: (reportDate: string) =>
    resource(["dailyCloseDayExpenses", reportDate] as const, ["expenses"]),
};

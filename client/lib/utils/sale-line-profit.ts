export const UNKNOWN_PROFIT_LABEL = "Unknown";
export const UNCOSTED_NOTE = "Some items have no cost price";

export function lineGrossProfit(item: {
  cost_price: number | null | undefined;
  total_price: number;
  quantity: number;
}): number | null {
  if (item.cost_price == null) return null;
  return item.total_price - item.cost_price * item.quantity;
}

export function profitIsKnown(revenue: number, uncostedRevenue: number): boolean {
  return !(uncostedRevenue > 0 && revenue - uncostedRevenue <= 0);
}

export function formatKnownMoney(value: number | null, format: (n: number) => string): string {
  return value == null ? UNKNOWN_PROFIT_LABEL : format(value);
}

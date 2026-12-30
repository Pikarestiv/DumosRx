import type { Kpi } from "./kpi-row";
import type { DailySalesPoint } from "@/lib/utils/daily-sales-series";
import { formatDateSafe, parseLocalDateOnly } from "@/lib/utils/date-utils";
import { profitMargin, profitMarginLabel } from "@/lib/utils/sale-line-profit";

type Money = (value: number) => string;
type Row = Record<string, unknown>;

export function salesKpis(
  { netSales, transactions, average, refunds, daily }: { netSales: number; transactions: number; average: number; refunds: number; daily: DailySalesPoint[] | null },
  money: Money,
): Kpi[] {
  const best = daily?.reduce<DailySalesPoint | null>((top, point) => (!top || point.total > top.total ? point : top), null);
  return [
    { label: "Net sales", value: money(netSales), sub: `${transactions} transaction${transactions === 1 ? "" : "s"}, after VAT and refunds` },
    { label: "Average sale", value: money(average), sub: "per transaction" },
    best && best.total > 0
      ? { label: "Best day", value: money(best.total), sub: formatDateSafe(parseLocalDateOnly(best.day), "EEE dd/MM/yyyy", best.day) }
      : { label: "Best day", value: "—", sub: daily ? "no sales yet" : "pick 92 days or fewer" },
    { label: "Refunds", value: money(refunds), sub: refunds > 0 ? "given back this period" : "none this period" },
  ];
}

export function profitKpis(
  { netSales, refunds, uncostedRevenue, grossProfit, expenses, netProfit }: { netSales: number; refunds: number; uncostedRevenue: number; grossProfit: number | null; expenses: number; netProfit: number | null },
  money: Money,
): Kpi[] {
  const pct = (value: number | null) => {
    const margin = profitMargin(value, netSales - uncostedRevenue);
    return margin == null ? "unknown share" : profitMarginLabel(margin, refunds > 0);
  };
  return [
    { label: "Net sales", value: money(netSales), sub: "after VAT and refunds" },
    { label: "Gross profit", value: grossProfit == null ? "Unknown" : money(grossProfit), sub: pct(grossProfit) },
    { label: "Expenses", value: money(expenses), sub: "spread expenses count their share" },
    {
      label: "Net profit",
      value: netProfit == null ? "Unknown" : money(netProfit),
      sub: pct(netProfit),
      tone: netProfit == null ? "default" : netProfit >= 0 ? "good" : "bad",
    },
  ];
}

export function stockKpis(
  { costValue, sellingValue, restock, expiringSoon, canViewCost }: { costValue: number; sellingValue: number; restock: Row[]; expiringSoon: Row[]; canViewCost: boolean },
  money: Money,
): Kpi[] {
  const out = restock.filter((r) => r.Status === "Out of stock").length;
  const low = restock.length - out;
  const expiringCost = expiringSoon.reduce((sum, r) => sum + (Number(r["Cost Value"]) || 0), 0);
  const kpis: Kpi[] = [];
  if (canViewCost) kpis.push({ label: "Stock value at cost", value: money(costValue), sub: "what you paid for what's on hand" });
  kpis.push(
    { label: "At selling price", value: money(sellingValue), sub: "if everything on hand sold" },
    { label: "Out of stock", value: String(out), sub: low > 0 ? `+ ${low} running low` : "none running low", tone: out > 0 ? "bad" : "default" },
    {
      label: "Expiring in 60 days",
      value: `${expiringSoon.length} batch${expiringSoon.length === 1 ? "" : "es"}`,
      sub: canViewCost ? `${money(expiringCost)} at cost` : "check the near-expiry report",
      tone: expiringSoon.length > 0 ? "warn" : "default",
    },
  );
  return kpis;
}

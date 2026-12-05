import { fetchProfitLossReportData } from "@/lib/db/queries/reports";
import { toQueryRange } from "@/lib/utils/date-range";
import type { AssistantTool } from "../types";
import { formatDateLabel, formatMoney } from "../reply-formatters";
import { formatKnownMoney, profitIsKnown, UNKNOWN_PROFIT_LABEL } from "@/lib/utils/sale-line-profit";

export interface ProfitSummaryResult {
  revenue: number;
  cogs: number;
  grossProfit: number | null;
  expenses: number;
  netProfit: number | null;
  margin: number | null;
  from: string;
  to: string;
}

export const profitSummaryTool: AssistantTool<{ from: string; to: string }, ProfitSummaryResult> = {
  name: "profit_summary",
  description: "Reports revenue, COGS, gross/net profit, expenses, and margin for a date range.",
  parameters: {
    from: { type: "string", description: "Start date YYYY-MM-DD", required: true },
    to: { type: "string", description: "End date YYYY-MM-DD", required: true },
  },
  requiredPermission: "view_financial_reports",
  examples: ["net profit this month", "how much gross profit did we make on 2026-09-01"],
  execute: async ({ from, to }) => {
    const range = toQueryRange({ from, to });
    const rows = await fetchProfitLossReportData(range.from, range.to);

    let revenue = 0;
    let cogs = 0;
    let uncosted = 0;
    let expenses = 0;

    for (const row of rows) {
      revenue += Number(row["Revenue"]);
      cogs += Number(row["COGS"]);
      uncosted += Number(row["Revenue Without Cost"]);
      expenses += Number(row["Expenses"]);
    }

    const costedRevenue = revenue - uncosted;
    const known = profitIsKnown(revenue, uncosted);
    const grossProfit = known ? costedRevenue - cogs : null;
    const netProfit = grossProfit == null ? null : grossProfit - expenses;
    const margin = netProfit == null ? null : costedRevenue > 0 ? netProfit / costedRevenue : 0;
    return { revenue, cogs, grossProfit, expenses, netProfit, margin, from, to };
  },
  format: (result, _args, ctx) => {
    const range =
      result.from === result.to
        ? formatDateLabel(result.from)
        : `${formatDateLabel(result.from)} to ${formatDateLabel(result.to)}`;

    return {
      kind: "answer",
      text: `${range}: revenue ${formatMoney(result.revenue, ctx)}, gross profit ${formatKnownMoney(result.grossProfit, (n) => formatMoney(n, ctx))}, net profit ${formatKnownMoney(result.netProfit, (n) => formatMoney(n, ctx))} (margin ${result.margin == null ? UNKNOWN_PROFIT_LABEL : `${(result.margin * 100).toFixed(1)}%`}).`,
    };
  },
};

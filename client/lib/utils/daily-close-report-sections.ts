import {
  CASH_EXPECTED_FLOAT_NOTE,
  CASH_EXPECTED_LABEL,
  DAILY_CLOSE_PROFIT_AFTER_EXPENSES_LABEL,
  DAILY_CLOSE_PROFIT_LABEL,
  METHOD_TOTALS_NOTE,
  type FigureBreakdown,
} from "@/lib/utils/daily-close-breakdown";

export interface DailyCloseTotals {
  total: number;
  refunds: number;
  cash: number;
  transfer: number;
  card: number;
  credit: number;
  other: number;
  cardAccounts: Record<string, { name: string; total: number }>;
  transferAccounts: Record<string, { name: string; total: number }>;
}

export interface DailyCloseReportInput {
  aggregatedTotals: DailyCloseTotals;
  netCashBreakdown: FigureBreakdown;
  showProfit: boolean;
  totalProfit: number | null;
  profitAfterExpenses: number | null;
}

export interface ReportRow {
  label: string;
  amount: number | null;
  account?: boolean;
  total?: boolean;
}

export interface ReportSection {
  title: string;
  rows: ReportRow[];
  note?: string;
}

const accounts = (list: Record<string, { name: string; total: number }>): ReportRow[] =>
  Object.values(list).map((a) => ({ label: a.name, amount: a.total, account: true }));

export function dailyCloseReportSections({ aggregatedTotals: t, netCashBreakdown, showProfit, totalProfit, profitAfterExpenses }: DailyCloseReportInput): ReportSection[] {
  const sections: ReportSection[] = [
    {
      title: "Sales",
      rows: [
        { label: "Total sales (before refunds)", amount: t.total + t.refunds },
        { label: "Refunds", amount: 0 - t.refunds },
        { label: "Sales after refunds", amount: t.total, total: true },
      ],
    },
    {
      title: "How customers paid (before refunds)",
      rows: [
        { label: "Cash", amount: t.cash },
        { label: "Transfer", amount: t.transfer },
        ...accounts(t.transferAccounts),
        { label: "POS / Card", amount: t.card },
        ...accounts(t.cardAccounts),
        { label: "On credit", amount: t.credit },
        ...(t.other !== 0 ? [{ label: "Other or not recorded", amount: t.other }] : []),
      ],
      note: METHOD_TOTALS_NOTE,
    },
    {
      title: CASH_EXPECTED_LABEL,
      rows: [...netCashBreakdown.lines.map(({ label, amount }) => ({ label, amount })), { label: CASH_EXPECTED_LABEL, amount: netCashBreakdown.total, total: true }],
      note: CASH_EXPECTED_FLOAT_NOTE,
    },
  ];
  if (showProfit) {
    sections.push({
      title: "Profit (estimate)",
      rows: [
        { label: DAILY_CLOSE_PROFIT_LABEL, amount: totalProfit },
        { label: DAILY_CLOSE_PROFIT_AFTER_EXPENSES_LABEL, amount: profitAfterExpenses },
      ],
    });
  }
  return sections;
}

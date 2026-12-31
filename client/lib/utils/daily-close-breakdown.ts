import { roundMoney } from "@/lib/utils/pos-calculations";

export const DAILY_CLOSE_PROFIT_LABEL = "Profit before expenses (Est.)";
export const DAILY_CLOSE_PROFIT_AFTER_EXPENSES_LABEL = "Profit after expenses (Est.)";

export interface BreakdownLine {
  label: string;
  /** Signed: a deduction is negative. */
  amount: number;
  /** Where the user can inspect this component. */
  href?: string;
  paidOut?: boolean;
}

/** A headline figure and the lines it is the sum of. `total` is computed from
 * `lines`, so the two cannot disagree. */
export interface FigureBreakdown {
  lines: BreakdownLine[];
  total: number;
}

const expensesForDayHref = (reportDate: string) => `/expenses?from=${reportDate}&to=${reportDate}`;

function fromLines(lines: BreakdownLine[]): FigureBreakdown {
  return { lines, total: lines.reduce((sum, line) => sum + line.amount, 0) };
}

export const CASH_EXPECTED_LABEL = "Cash expected in tills";
export const CASH_EXPECTED_FLOAT_NOTE = "From the day's trading only; opening floats are not recorded, so they are left out. Add yours when you count the drawer.";
export const METHOD_TOTALS_NOTE = "Method totals are before refunds; refunds are listed separately.";
export const CASH_EXPECTED_SUB = "cash received − change − refunds − paid out";
export const CASH_EXPECTED_HOW =
  "Cash received counts the notes customers handed over, including the cash part of split payments. Change given back in cash comes off, even when the customer overpaid by transfer or card. Card, transfer and credit never reach the drawer.";

export function buildNetCashBreakdown({
  cashReceived,
  changeGiven,
  cashRefunds,
  cashExpenses,
  spotSourcingPayouts = 0,
  reportDate,
}: {
  cashReceived: number;
  changeGiven: number;
  cashRefunds: number;
  cashExpenses: number;
  spotSourcingPayouts?: number;
  reportDate: string;
}): FigureBreakdown {
  const out = (amount: number) => 0 - roundMoney(amount);
  const lines: BreakdownLine[] = [
    { label: "Cash received from customers", amount: roundMoney(cashReceived) },
    { label: "Change given back in cash", amount: out(changeGiven) },
    { label: "Cash refunded on returns", amount: out(cashRefunds) },
    { label: "Cash expenses paid out", amount: out(cashExpenses), href: expensesForDayHref(reportDate), paidOut: true },
  ];
  if (spotSourcingPayouts > 0) {
    lines.push({ label: "Spot-sourced stock purchased", amount: out(spotSourcingPayouts), paidOut: true });
  }
  return fromLines(lines);
}

export const cashPaidOut = (breakdown: FigureBreakdown) =>
  roundMoney(breakdown.lines.reduce((sum, line) => (line.paidOut ? sum - line.amount : sum), 0));

export function buildProfitBreakdown({
  grossSales,
  refunds,
  tax,
  costOfGoods,
  resellerPayouts,
  uncostedSales = 0,
}: {
  grossSales: number;
  refunds: number;
  tax: number;
  costOfGoods: number;
  resellerPayouts: number;
  uncostedSales?: number;
}): FigureBreakdown {
  return fromLines([
    { label: "Sales", amount: grossSales },
    { label: "Refunds", amount: -refunds },
    { label: "VAT / tax collected (not yours to keep)", amount: -tax },
    ...(uncostedSales
      ? [{ label: "Sales of items with no cost price (profit unknown)", amount: -uncostedSales }]
      : []),
    { label: "Cost of goods sold, minus returned stock", amount: -costOfGoods },
    ...(resellerPayouts
      ? [{ label: "Reseller commission paid out", amount: -resellerPayouts }]
      : []),
  ]);
}

export function buildProfitAfterExpensesBreakdown({
  profitBreakdown,
  dayExpenses,
  reportDate,
}: {
  profitBreakdown: FigureBreakdown;
  dayExpenses: number;
  reportDate: string;
}): FigureBreakdown {
  return fromLines([
    ...profitBreakdown.lines,
    { label: "Expenses for this day", amount: -dayExpenses, href: expensesForDayHref(reportDate) },
  ]);
}

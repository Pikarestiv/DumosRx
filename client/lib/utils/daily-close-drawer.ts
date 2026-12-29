import { roundMoney } from "@/lib/utils/pos-calculations";

interface DrawerSplit {
  method?: string;
  amount: number;
}

interface DrawerPayment {
  payment_method?: string | null;
  payment_details?: string | null;
  change_given?: number | null;
}

export interface DrawerSale extends DrawerPayment {
  total_amount: number;
}

export interface DrawerReturn extends DrawerPayment {
  total_refunded: number;
}

function readSplits(details: string | null | undefined): DrawerSplit[] | null {
  if (!details) return null;
  try {
    const parsed = JSON.parse(details) as { splits?: unknown };
    return Array.isArray(parsed?.splits) ? (parsed.splits as DrawerSplit[]) : null;
  } catch {
    return null;
  }
}

function splitsNetOfChange(splits: DrawerSplit[], change: number | null | undefined): DrawerSplit[] {
  let remaining = Math.max(0, change || 0);
  return splits.map((split) => {
    if (remaining <= 0 || split.method?.toLowerCase() !== "cash") return split;
    const taken = Math.min(remaining, Math.max(0, split.amount));
    remaining -= taken;
    return { ...split, amount: roundMoney(split.amount - taken) };
  });
}

const isCash = (split: DrawerSplit) => split.method?.toLowerCase() === "cash";
const method = (payment: DrawerPayment) => payment.payment_method?.toLowerCase();

function saleCash(sale: DrawerSale): number {
  if (method(sale) === "cash") return sale.total_amount;
  if (method(sale) !== "mixed") return 0;
  const splits = readSplits(sale.payment_details);
  if (!splits) return 0;
  return splitsNetOfChange(splits, sale.change_given).filter(isCash).reduce((sum, s) => sum + s.amount, 0);
}

function refundCash(ret: DrawerReturn): number {
  if (method(ret) === "cash") return ret.total_refunded;
  if (method(ret) !== "mixed") return 0;
  const splits = splitsNetOfChange(readSplits(ret.payment_details) ?? [], ret.change_given).filter((s) => s.amount > 0);
  const splitsTotal = splits.reduce((sum, s) => sum + s.amount, 0);
  if (splitsTotal <= 0) return 0;
  return splits.filter(isCash).reduce((sum, s) => sum + (s.amount / splitsTotal) * ret.total_refunded, 0);
}

export function drawerCashForDay(sales: DrawerSale[], returns: DrawerReturn[]): { cashSales: number; cashRefunds: number } {
  return {
    cashSales: sales.reduce((sum, sale) => sum + saleCash(sale), 0),
    cashRefunds: returns.reduce((sum, ret) => sum + refundCash(ret), 0),
  };
}

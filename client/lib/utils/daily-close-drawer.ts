import { roundMoney } from "@/lib/utils/pos-calculations";
import { isCashMethod, readSplits, salePaymentParts, type PayableSale } from "@/lib/utils/sale-payment-parts";

export type DrawerSale = PayableSale;

export interface DrawerReturn extends Omit<PayableSale, "total_amount"> {
  total_refunded: number;
}

export interface DrawerCash {
  cashReceived: number;
  changeGiven: number;
  cashRefunds: number;
}

function cashReceived(sale: DrawerSale): number {
  const method = (sale.payment_method ?? "").toLowerCase();
  if (method === "cash") return (sale.total_amount || 0) + Math.max(0, sale.change_given || 0);
  if (method !== "mixed") return 0;
  return readSplits(sale.payment_details).filter((s) => isCashMethod(s.method)).reduce((sum, s) => sum + s.amount, 0);
}

const refundCash = (ret: DrawerReturn) => salePaymentParts({ ...ret, total_amount: 1 }).cash * (ret.total_refunded || 0);

export function drawerCashForDay(sales: DrawerSale[], returns: DrawerReturn[]): DrawerCash {
  return {
    cashReceived: roundMoney(sales.reduce((sum, sale) => sum + cashReceived(sale), 0)),
    changeGiven: roundMoney(sales.reduce((sum, sale) => sum + Math.max(0, sale.change_given || 0), 0)),
    cashRefunds: roundMoney(returns.reduce((sum, ret) => sum + refundCash(ret), 0)),
  };
}

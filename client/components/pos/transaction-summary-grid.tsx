"use client";

import { formatCurrency } from "@/lib/utils";
import type { SaleWithDetails, SaleItemDetail } from "@/lib/types/sale";
import { formatKnownMoney, profitIsKnown, UNCOSTED_NOTE } from "@/lib/utils/sale-line-profit";

function itemCost(item: SaleItemDetail): number | null {
  return item.cost_price ?? item.med_cost_price ?? null;
}

export function computeSaleProfit(
  sale: SaleWithDetails,
  items: SaleItemDetail[],
  totalRefunded: number,
): number | null {
  let keptCost = 0;
  let keptUncostedRevenue = 0;
  for (const item of items ?? []) {
    const keptQuantity = item.quantity - (item.returned_quantity || 0);
    const cost = itemCost(item);
    if (cost == null) {
      keptUncostedRevenue += item.quantity > 0 ? (item.total_price * keptQuantity) / item.quantity : 0;
    } else {
      keptCost += cost * keptQuantity;
    }
  }
  const revenue = (sale.total_amount ?? sale.total ?? 0) - totalRefunded;
  if (!profitIsKnown(revenue, keptUncostedRevenue)) return null;
  return revenue - keptUncostedRevenue - keptCost;
}

interface TransactionSummaryGridProps {
  sale: SaleWithDetails;
  totalRefunded: number;
  profit: number | null;
  showProfit: boolean;
  currencyCode?: string;
}

export function TransactionSummaryGrid({
  sale,
  totalRefunded,
  profit,
  showProfit,
  currencyCode,
}: TransactionSummaryGridProps) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 mt-2 p-3 sm:p-4 bg-muted/30 rounded-lg">
      <div>
        <p className="text-xs sm:text-sm text-muted-foreground">Customer</p>
        <p className="font-medium text-sm sm:text-base">
          {sale.customer_name || "Walk-in"}
        </p>
      </div>
      <div>
        <p className="text-xs sm:text-sm text-muted-foreground">
          Payment Method
        </p>
        <p className="font-medium capitalize text-sm sm:text-base">
          {sale.payment_method}
        </p>
      </div>
      <div>
        <p className="text-xs sm:text-sm text-muted-foreground">
          Total Sale
        </p>
        <p className="font-medium text-base sm:text-lg text-primary">
          {formatCurrency(
            sale.total_amount ?? sale.total ?? 0,
            currencyCode,
          )}
        </p>
        {totalRefunded > 0 && (
          <p className="text-xs font-medium text-destructive mt-0.5">
            -{formatCurrency(totalRefunded, currencyCode)} refunded
          </p>
        )}
      </div>
      {showProfit && (
        <div>
          <p className="text-xs sm:text-sm text-muted-foreground">
            Total Profit
          </p>
          <p
            className={`font-medium text-base sm:text-lg ${profit == null ? "text-muted-foreground" : profit >= 0 ? "text-emerald-600" : "text-destructive"}`}
          >
            {formatKnownMoney(profit, (value) => formatCurrency(value, currencyCode))}
          </p>
          {profit == null && <p className="text-xs text-muted-foreground mt-0.5">{UNCOSTED_NOTE}</p>}
        </div>
      )}
    </div>
  );
}

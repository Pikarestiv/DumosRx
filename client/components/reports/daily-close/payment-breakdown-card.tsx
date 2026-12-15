import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatReportMoney } from "@/lib/utils/report-cell-format";

interface PaymentBreakdownCardProps {
  currencyCode?: string;
  aggregatedTotals: {
    cash: number;
    card: number;
    transfer: number;
    credit: number;
    // Unrecognized/legacy payment_method, or a mixed refund with no split data to prorate - only shown when non-zero, so Cash…
    // Rationale: docs/CLIENT_COMMENTS.md#block-components-reports-daily-close-payment-breakdown-card-tsx-L11
    other?: number;
    cardAccounts?: Record<string, {name: string; total: number}>;
    transferAccounts?: Record<string, {name: string; total: number}>;
  };
}

export function PaymentBreakdownCard({
  currencyCode,
  aggregatedTotals,
}: PaymentBreakdownCardProps) {
  const cardAccounts = Object.values(aggregatedTotals.cardAccounts || {});
  const transferAccounts = Object.values(aggregatedTotals.transferAccounts || {});

  return (
    <Card>
      <CardHeader>
        <CardTitle className="font-serif">Payment Breakdown</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="space-y-4">
          <div className="flex justify-between items-center border-b pb-2">
            <span className="font-medium text-muted-foreground">Cash</span>
            <span className="font-bold">
              {formatReportMoney(aggregatedTotals.cash, currencyCode)}
            </span>
          </div>

          <div className="border-b pb-2">
            <div className="flex justify-between items-center mb-1">
              <span className="font-medium text-muted-foreground">Card / POS</span>
              <span className="font-bold">
                {formatReportMoney(aggregatedTotals.card, currencyCode)}
              </span>
            </div>
            {cardAccounts.length > 0 && (
              <div className="pl-4 space-y-1">
                {cardAccounts.map((acc, i) => (
                  <div key={i} className="flex justify-between items-center text-xs text-muted-foreground">
                    <span>↳ {acc.name}</span>
                    <span>{formatReportMoney(acc.total, currencyCode)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="border-b pb-2">
            <div className="flex justify-between items-center mb-1">
              <span className="font-medium text-muted-foreground">Transfer / Mobile</span>
              <span className="font-bold">
                {formatReportMoney(aggregatedTotals.transfer, currencyCode)}
              </span>
            </div>
            {transferAccounts.length > 0 && (
              <div className="pl-4 space-y-1">
                {transferAccounts.map((acc, i) => (
                  <div key={i} className="flex justify-between items-center text-xs text-muted-foreground">
                    <span>↳ {acc.name}</span>
                    <span>{formatReportMoney(acc.total, currencyCode)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex justify-between items-center pb-2">
            <span className="font-medium text-muted-foreground">Credit Sales</span>
            <span className="font-bold">
              {formatReportMoney(aggregatedTotals.credit, currencyCode)}
            </span>
          </div>

          {!!aggregatedTotals.other && (
            <div className="flex justify-between items-center pb-2">
              <span className="font-medium text-muted-foreground">Other (uncategorized)</span>
              <span className="font-bold">
                {formatReportMoney(aggregatedTotals.other, currencyCode)}
              </span>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

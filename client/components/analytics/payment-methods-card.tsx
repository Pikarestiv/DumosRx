"use client";

import { Card } from "@/components/ui/card";
import { useStore } from "@/lib/context/store-context";
import { formatMetricCurrency } from "@/lib/utils";
import type { PaymentMethodBreakdown } from "@/lib/db/queries/reports";

const METHOD_LABELS: { key: keyof PaymentMethodBreakdown; label: string }[] = [
  { key: "cash", label: "Cash" },
  { key: "card", label: "POS / Card" },
  { key: "transfer", label: "Transfer" },
  { key: "credit", label: "On credit (owed to you)" },
  { key: "other", label: "Other or not recorded" },
];

interface PaymentMethodsCardProps {
  breakdown: PaymentMethodBreakdown | undefined;
  methodFiltered?: boolean;
}

export function PaymentMethodsCard({ breakdown, methodFiltered = false }: PaymentMethodsCardProps) {
  const { storeProfile } = useStore();
  const total = breakdown ? METHOD_LABELS.reduce((sum, m) => sum + breakdown[m.key], 0) : 0;
  const rows = breakdown
    ? METHOD_LABELS.map((m) => ({ ...m, amount: breakdown[m.key] }))
        .filter((row) => row.amount > 0.005)
        .sort((a, b) => b.amount - a.amount)
    : [];

  return (
    <Card className="p-5 border shadow-sm rounded-2xl">
      <div>
        <div className="text-[14.5px] font-semibold mb-0.5">How customers paid</div>
        <div className="text-[12px] text-muted-foreground">
          Gross sales before refunds. A split sale counts under each method it used.
          {methodFiltered && " The payment method filter doesn't apply to this card."}
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="py-10 text-center text-[13px] text-muted-foreground">
          No sales in this period. Pick a longer period, or check that this device has synced.
        </p>
      ) : (
        <ul className="flex flex-col gap-3.5">
          {rows.map((row) => {
            const percent = total > 0 ? (row.amount / total) * 100 : 0;
            return (
              <li key={row.key}>
                <div className="flex items-baseline justify-between gap-2 mb-1.5 text-[13px]">
                  <span className="font-medium">{row.label}</span>
                  <span className="tabular-nums">
                    <span className="font-semibold">{formatMetricCurrency(row.amount, storeProfile?.currency)}</span>{" "}
                    <span className="text-muted-foreground">{percent.toFixed(1)}%</span>
                  </span>
                </div>
                <div className="h-2 bg-secondary rounded-full overflow-hidden">
                  <div className="h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

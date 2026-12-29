import Link from "next/link";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { PaymentBucket } from "@/lib/utils/sale-payment-parts";
import { CARD_LINK, DASHBOARD_CARD } from "./today-stat-card";

const METHODS: { key: PaymentBucket; label: string; colour: string }[] = [
  { key: "cash", label: "Cash", colour: "bg-blue-600" },
  { key: "transfer", label: "Transfer", colour: "bg-teal-500" },
  { key: "card", label: "Card", colour: "bg-violet-500" },
  { key: "credit", label: "On credit", colour: "bg-amber-500" },
  { key: "other", label: "Other", colour: "bg-slate-400" },
];

interface PaymentSplitCardProps {
  payments: Record<PaymentBucket, number> | null;
  total: number;
  href: string;
  format: (amount: number) => string;
  className?: string;
}

export function PaymentSplitCard({ payments, total, href, format, className }: PaymentSplitCardProps) {
  const parts = payments ? METHODS.filter((m) => payments[m.key] > 0).map((m) => ({ ...m, amount: payments[m.key] })) : [];
  const share = (amount: number) => (total > 0 ? Math.round((amount / total) * 100) : 0);
  const hasSales = parts.length > 0;

  return (
    <Link
      href={href}
      aria-label="How customers paid, open Daily close"
      className={cn(DASHBOARD_CARD, CARD_LINK, "min-w-0 flex-col justify-between gap-3 p-4 sm:p-5", hasSales ? "flex" : "hidden sm:flex", className)}
    >
      <h2 className="flex min-h-9 items-center text-sm font-medium text-muted-foreground">How customers paid</h2>
      {!payments ? (
        <Skeleton className="h-3.5 w-full" />
      ) : hasSales ? (
        <>
          <div role="img" aria-label={parts.map((p) => `${p.label} ${share(p.amount)}%`).join(", ")} className="flex h-3.5 gap-0.5 overflow-hidden rounded-full">
            {parts.map((p) => (
              <span key={p.key} className={p.colour} style={{ flexGrow: p.amount, flexBasis: 0 }} />
            ))}
          </div>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-4">
            {parts.map((p) => (
              <div key={p.key} className="min-w-0">
                <dt className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
                  <span aria-hidden="true" className={cn("h-2 w-2 shrink-0 rounded-sm", p.colour)} />
                  {p.label}
                </dt>
                <dd className="mt-0.5 text-[15px] font-semibold tabular-nums text-foreground">{format(p.amount)}</dd>
              </div>
            ))}
          </dl>
        </>
      ) : (
        <>
          <span aria-hidden="true" className="h-3.5 w-full rounded-full bg-muted" />
          <p className="text-[13px] text-muted-foreground">Cash, transfer, card and credit show here after the first sale.</p>
        </>
      )}
    </Link>
  );
}

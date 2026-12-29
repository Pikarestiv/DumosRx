import Link from "next/link";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { PaymentBucket } from "@/lib/utils/sale-payment-parts";
import { CARD_LINK, DASHBOARD_CARD } from "./today-stat-card";

type Split = Record<PaymentBucket, number>;
type Method = { key: PaymentBucket; label: string; colour: string };

const METHODS: Method[] = [
  { key: "cash", label: "Cash", colour: "bg-blue-600" },
  { key: "transfer", label: "Transfer", colour: "bg-teal-500" },
  { key: "card", label: "Card", colour: "bg-violet-500" },
  { key: "credit", label: "On credit", colour: "bg-amber-500" },
  { key: "other", label: "Other", colour: "bg-slate-400" },
];
const PLACEHOLDER_METHODS = METHODS.filter((m) => m.key !== "other");

interface PaymentSplitCardProps {
  payments: Split | null;
  yesterday: Split | null;
  href: string;
  format: (amount: number) => string;
  className?: string;
}

const partsOf = (split: Split | null) =>
  split ? METHODS.filter((m) => split[m.key] > 0).map((m) => ({ ...m, amount: split[m.key] })) : [];

function Legend({ parts, format }: { parts: (Method & { amount: number })[]; format: (amount: number) => string }) {
  return (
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
  );
}

export function PaymentSplitCard({ payments, yesterday, href, format, className }: PaymentSplitCardProps) {
  const todayParts = partsOf(payments);
  const showsYesterday = todayParts.length === 0 && partsOf(yesterday).length > 0;
  const parts = showsYesterday ? partsOf(yesterday) : todayParts;
  const total = parts.reduce((sum, p) => sum + p.amount, 0);
  const share = (amount: number) => Math.round((amount / total) * 100);
  const loading = !payments || (todayParts.length === 0 && !yesterday);

  return (
    <Link
      href={href}
      aria-label={`How customers paid${showsYesterday ? " yesterday" : ""}, open Daily close`}
      className={cn(DASHBOARD_CARD, CARD_LINK, "flex min-w-0 flex-col justify-between gap-3 p-4 sm:p-5", className)}
    >
      <h2 className="flex min-h-9 items-center justify-between gap-2 text-sm font-medium text-muted-foreground">
        How customers paid
        {showsYesterday && (
          <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-foreground">Yesterday</span>
        )}
      </h2>
      {loading ? (
        <Skeleton className="h-3.5 w-full" />
      ) : parts.length > 0 ? (
        <>
          <div
            role="img"
            aria-label={`${showsYesterday ? "Yesterday: " : ""}${parts.map((p) => `${p.label} ${share(p.amount)}%`).join(", ")}`}
            className="flex h-3.5 gap-0.5 overflow-hidden rounded-full"
          >
            {parts.map((p) => (
              <span key={p.key} className={p.colour} style={{ flexGrow: p.amount, flexBasis: 0 }} />
            ))}
          </div>
          <Legend parts={parts} format={format} />
        </>
      ) : (
        <>
          <span aria-hidden="true" className="h-3.5 w-full rounded-full bg-muted" />
          <Legend parts={PLACEHOLDER_METHODS.map((m) => ({ ...m, amount: 0 }))} format={format} />
          <p className="text-[13px] text-muted-foreground">Fills in after your first sale</p>
        </>
      )}
    </Link>
  );
}

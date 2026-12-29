import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export const DASHBOARD_CARD =
  "bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm";

export const CARD_LINK = "transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const TONES = {
  emerald: { tile: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400", bars: "text-emerald-500" },
  amber: { tile: "bg-amber-500/10 text-amber-700 dark:text-amber-400", bars: "text-amber-500" },
  blue: { tile: "bg-blue-500/10 text-blue-700 dark:text-blue-400", bars: "text-blue-500" },
} as const;

export type CardTone = keyof typeof TONES;

const BIG_NUMBER = 1_000_000;

function DecorationBars({ tone, onPhone }: { tone: CardTone; onPhone: boolean }) {
  return (
    <svg
      aria-hidden="true"
      data-testid="card-decoration"
      viewBox="0 0 65 64"
      className={cn("pointer-events-none absolute right-4 top-4 h-14 w-14 opacity-20", TONES[tone].bars, !onPhone && "hidden sm:block")}
      fill="currentColor"
    >
      <rect x="0" y="38" width="9" height="26" rx="3" />
      <rect x="14" y="20" width="9" height="44" rx="3" />
      <rect x="28" y="31" width="9" height="33" rx="3" />
      <rect x="42" y="0" width="9" height="64" rx="3" />
      <rect x="56" y="14" width="9" height="50" rx="3" />
    </svg>
  );
}

interface TodayStatCardProps {
  label: string;
  icon: LucideIcon;
  tone: CardTone;
  value: string | null;
  amount: number;
  href: string;
  lines?: ReactNode;
  barsOnPhone?: boolean;
  className?: string;
}

export function TodayStatCard({ label, icon: Icon, tone, value, amount, href, lines, barsOnPhone = false, className }: TodayStatCardProps) {
  const decorated = Math.abs(amount) < BIG_NUMBER;
  const clearOfBars = decorated && (barsOnPhone ? "pr-16" : "sm:pr-16");
  return (
    <Link href={href} className={cn(DASHBOARD_CARD, CARD_LINK, "relative flex min-w-0 flex-col gap-2 p-4 sm:p-5", className)}>
      {decorated && <DecorationBars tone={tone} onPhone={barsOnPhone} />}
      <span className={cn("flex items-center gap-2.5 text-sm font-medium text-muted-foreground", clearOfBars)}>
        <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl", TONES[tone].tile)}>
          <Icon aria-hidden="true" className="h-[18px] w-[18px]" />
        </span>
        {label}
      </span>
      {value === null ? (
        <Skeleton className="h-8 w-28" />
      ) : (
        <span className={cn("text-2xl sm:text-[28px] font-bold leading-tight tracking-tight tabular-nums text-foreground", clearOfBars)}>{value}</span>
      )}
      {value !== null && lines && <span className="flex flex-col gap-0.5 text-[13px] text-muted-foreground">{lines}</span>}
    </Link>
  );
}

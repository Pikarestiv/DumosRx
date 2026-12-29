import { useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export const NOT_ADDED = <span className="text-amber-700 dark:text-amber-400">Not added</span>;

export const CARD_SURFACE = "rounded-3xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900";

interface SectionCardProps {
  title: string;
  action?: ReactNode;
  description?: string;
  className?: string;
  children: ReactNode;
}

export function SectionCard({ title, action, description, className, children }: SectionCardProps) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn(CARD_SURFACE, "overflow-hidden", className)}>
      <div className="flex min-h-16 flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3 sm:px-6 dark:border-slate-800">
        <div className="min-w-0">
          <h2 id={id} className="font-serif text-xl font-bold text-slate-900 dark:text-white">
            {title}
          </h2>
          {description && <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

interface InfoRowProps {
  label: string;
  children: ReactNode;
  aside?: ReactNode;
}

export function InfoRow({ label, children, aside }: InfoRowProps) {
  return (
    <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-baseline gap-x-4 gap-y-1 border-b border-slate-100 px-5 py-3.5 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_minmax(0,3fr)_auto] sm:px-6 dark:border-slate-800">
      <dt className="text-slate-500 dark:text-slate-400">{label}</dt>
      <dd className="min-w-0 break-words font-medium text-slate-900 dark:text-slate-100">{children}</dd>
      {aside && <dd className="col-start-2 text-sm text-slate-500 sm:col-start-auto sm:text-right dark:text-slate-400">{aside}</dd>}
    </div>
  );
}

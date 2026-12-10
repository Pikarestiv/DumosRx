import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export const SETTINGS_CARD_SURFACE =
  "bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm";

export const SECTION_DIVIDER = "border-b border-slate-100 dark:border-slate-800";

export function SettingsCardHeader({
  title,
  titleId,
  description,
  action,
}: {
  title: string;
  titleId?: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className={cn("flex flex-wrap items-start justify-between gap-3 px-5 py-5 sm:px-6", SECTION_DIVIDER)}>
      <div className="min-w-0">
        <h2 id={titleId} className="font-serif text-lg font-semibold">{title}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      </div>
      {action}
    </div>
  );
}

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export const SETTINGS_CARD_SURFACE =
  "bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm";

export const SECTION_DIVIDER = "border-b border-slate-100 dark:border-slate-800";

/** Text beside a control: full width below a 480px-wide container, so the control wraps under it; beside it from 480px.
 * A switch always stays beside its text. Put WRAP_ROW on the flex row and WRAP_ROW_TEXT on the text block. */
export const WRAP_ROW = "@container/row group/row flex flex-wrap items-center justify-between gap-3";
export const WRAP_ROW_TEXT =
  "min-w-0 flex-1 basis-full @min-[30rem]/row:basis-0 group-has-[[data-slot=switch]]/row:basis-0";

export function SettingsCardHeader({
  title,
  titleId,
  description,
  chip,
  action,
}: {
  title: string;
  titleId?: string;
  description?: ReactNode;
  chip?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className={cn(WRAP_ROW, "items-start px-5 py-5 sm:px-6", SECTION_DIVIDER)}>
      <div className={WRAP_ROW_TEXT}>
        <div className="flex flex-wrap items-center gap-2">
          <h2 id={titleId} className="text-lg font-semibold">{title}</h2>
          {chip}
        </div>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {action}
    </div>
  );
}

export function SettingsCard({
  title,
  description,
  chip,
  action,
  className,
  children,
}: {
  title?: string;
  description?: ReactNode;
  chip?: ReactNode;
  action?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <section className={cn(SETTINGS_CARD_SURFACE, "overflow-hidden", className)}>
      {title && <SettingsCardHeader title={title} description={description} chip={chip} action={action} />}
      <div className="divide-y divide-slate-100 dark:divide-slate-800">{children}</div>
    </section>
  );
}

export function SettingRow({
  title,
  titleId,
  description,
  badge,
  muted,
  nested,
  children,
}: {
  title: ReactNode;
  titleId?: string;
  description?: ReactNode;
  badge?: ReactNode;
  muted?: boolean;
  nested?: boolean;
  children?: ReactNode;
}) {
  return (
    <div
      className={cn(WRAP_ROW, "px-5 py-4 sm:px-6", nested && "bg-slate-50/70 pl-8 sm:pl-10 dark:bg-slate-950/30")}
    >
      <div className={cn(WRAP_ROW_TEXT, muted && "opacity-60")}>
        <div className="flex flex-wrap items-center gap-2">
          <span id={titleId} className="text-sm font-semibold">{title}</span>
          {badge}
        </div>
        {description && <div className="mt-0.5 text-sm text-muted-foreground">{description}</div>}
      </div>
      {children}
    </div>
  );
}

export function SettingsLinkCard({ title, description, action }: { title: string; description: string; action: ReactNode }) {
  return (
    <div className={cn(WRAP_ROW, "rounded-3xl border border-dashed border-slate-300 px-5 py-4 sm:px-6 dark:border-slate-700")}>
      <div className={WRAP_ROW_TEXT}>
        <p className="text-sm font-semibold">{title}</p>
        <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>
      </div>
      {action}
    </div>
  );
}

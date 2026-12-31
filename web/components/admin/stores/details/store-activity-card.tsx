"use client";

import { useState } from "react";
import Link from "next/link";
import { Package, Pencil, Plus, ShoppingCart, TriangleAlert, User } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatDateSafe } from "@/lib/utils/date-utils";
import { adminStoreActivityPath } from "@/lib/admin-routes";
import { useStoreActivity } from "@/lib/api/admin-hooks-store-activity";
import { dayLabel, mergeDays, timeRange } from "@/lib/admin/store-activity-format";
import type { StoreActivityEvent, StoreActivityKind } from "@/lib/types/admin-store-activity";
import { Skeleton } from "@/components/ui/skeleton";
import { SectionCard } from "./store-page-primitives";

const FILTERS: Array<[StoreActivityKind, string]> = [
  ["all", "All"],
  ["sales", "Sales"],
  ["stock", "Stock"],
  ["people", "People"],
];

const EMPTY = new Map<StoreActivityKind, string>([
  ["all", "Nothing recorded yet."],
  ["sales", "No sales recorded yet."],
  ["stock", "No stock changes recorded yet."],
  ["people", "No sign-ins or staff changes recorded yet."],
]);

const STRETCH = "Nothing turned up in the stretch we looked through. Show older looks further back.";

function EventIcon({ name, className }: { name: string; className: string }) {
  switch (name) {
    case "sale":
      return <ShoppingCart aria-hidden className={className} />;
    case "stock":
      return <Package aria-hidden className={className} />;
    case "edit":
      return <Pencil aria-hidden className={className} />;
    case "person":
      return <User aria-hidden className={className} />;
    case "alert":
      return <TriangleAlert aria-hidden className={className} />;
    default:
      return <Plus aria-hidden className={className} />;
  }
}

const LINK = "inline-flex min-h-11 items-center font-semibold text-indigo-700 hover:underline disabled:opacity-60 dark:text-indigo-400";
const MESSAGE = "px-5 py-5 text-slate-600 sm:px-6 dark:text-slate-400";

const isMissingRoute = (error: unknown) => (error as { response?: { status?: number } } | null)?.response?.status === 404;

function instants(event: StoreActivityEvent): string {
  const first = formatDateSafe(event.first_at, "dd/MM/yyyy HH:mm", "");
  const last = formatDateSafe(event.last_at, "dd/MM/yyyy HH:mm", "");
  return last && last !== first ? `${first} to ${last}` : first;
}

function EventRow({ event }: { event: StoreActivityEvent }) {
  const time = timeRange(event);
  const tooltip = instants(event);
  const alert = event.icon === "alert";
  return (
    <li className="flex gap-3 border-b border-slate-100 px-5 py-4 last:border-b-0 sm:px-6 dark:border-slate-800">
      <EventIcon name={event.icon} className={cn("mt-0.5 h-5 w-5 shrink-0", alert ? "text-rose-700 dark:text-rose-400" : "text-slate-500 dark:text-slate-400")} />
      <span title={tooltip} className="hidden w-36 shrink-0 tabular-nums text-slate-500 md:block dark:text-slate-400">{time}</span>
      <div className="min-w-0">
        <p className="font-semibold text-slate-900 dark:text-white">{event.total ? `${event.title}, ${event.total}` : event.title}</p>
        {event.detail && <p className="text-slate-500 dark:text-slate-400">{event.detail}</p>}
        <p title={tooltip} className="tabular-nums text-slate-500 md:hidden dark:text-slate-400">{time}</p>
      </div>
    </li>
  );
}

export function StoreActivityCard({ storeId, storeName }: { storeId: string; storeName: string }) {
  const [kind, setKind] = useState<StoreActivityKind>("all");
  const query = useStoreActivity(storeId, kind);
  const pages = query.data?.pages ?? [];
  const days = mergeDays(pages);
  const storeToday = pages[0]?.store_today ?? "";
  const lookedThroughNothing = query.hasNextPage && (pages.at(-1)?.days.length ?? 0) === 0;

  let body;
  if (query.isPending) {
    body = (
      <div role="status" aria-label="Loading activity" className="space-y-3 px-5 py-5 sm:px-6">
        {[0, 1, 2].map((n) => <Skeleton key={n} className="h-12 w-full rounded-xl" />)}
      </div>
    );
  } else if (query.isError && days.length === 0) {
    body = isMissingRoute(query.error) ? (
      <p className={MESSAGE}>This server doesn&apos;t group store activity yet. It needs the latest server update; the Raw log still lists every row.</p>
    ) : (
      <div className={cn(MESSAGE, "flex flex-wrap items-center gap-3")}>
        <p>Couldn&apos;t load activity.</p>
        <button type="button" className={LINK} onClick={() => void query.refetch()}>Retry</button>
      </div>
    );
  } else if (days.length === 0) {
    body = query.hasNextPage ? null : <p className={MESSAGE}>{EMPTY.get(kind)}</p>;
  } else {
    body = days.map((day) => (
      <section key={day.date} aria-labelledby={`activity-day-${day.date}`}>
        <h3 id={`activity-day-${day.date}`} className="border-b border-slate-200 bg-slate-50 px-5 py-2 text-sm font-semibold text-slate-600 sm:px-6 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
          {dayLabel(day.date, storeToday)}
        </h3>
        <ul>{day.events.map((event) => <EventRow key={event.id} event={event} />)}</ul>
      </section>
    ));
  }

  return (
    <SectionCard
      title="Activity"
      action={
        <div role="group" aria-label="Show" className="flex w-full rounded-xl bg-slate-100 p-1 sm:w-auto dark:bg-slate-800">
          {FILTERS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={kind === value}
              onClick={() => setKind(value)}
              className={cn(
                "min-h-11 flex-1 rounded-lg px-3 text-sm font-medium text-slate-600 sm:flex-none dark:text-slate-300",
                kind === value && "bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      }
    >
      {body}
      {lookedThroughNothing && !query.isFetchingNextPage && <p className={cn(MESSAGE, days.length > 0 && "border-t border-slate-200 dark:border-slate-800")}>{STRETCH}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-5 py-2 sm:px-6 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-3">
          {query.hasNextPage && (
            <button type="button" className={LINK} disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
              {query.isFetchingNextPage ? "Loading…" : "Show older"}
            </button>
          )}
          {query.isFetchNextPageError && !query.isFetchingNextPage && (
            <p role="status" className="text-sm text-rose-700 dark:text-rose-400">Couldn&apos;t load older activity.</p>
          )}
        </div>
        <Link href={adminStoreActivityPath(storeId, storeName)} className={LINK}>Raw log</Link>
      </div>
    </SectionCard>
  );
}

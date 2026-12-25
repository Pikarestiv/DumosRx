"use client";

import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useStoreRowPermissions } from "@/hooks/use-store-menu-items";
import { isSuspended, toSummary } from "@/lib/admin/store-detail-summary";
import type { StoreActions } from "@/hooks/use-store-actions";
import type { AdminStoreDetail } from "@/lib/types/admin-store-detail";
import { SectionCard } from "./store-page-primitives";

interface StatusRow {
  key: string;
  title: string;
  line: string;
  control: ReactNode;
}

const DANGER = "h-11 shrink-0 rounded-xl border-rose-200 font-semibold text-rose-700 hover:bg-rose-50 hover:text-rose-800 dark:border-rose-900 dark:text-rose-400 dark:hover:bg-rose-950";
const PLAIN = "h-11 shrink-0 rounded-xl font-semibold dark:border-slate-800";

export function StoreStatusCard({ store, actions }: { store: AdminStoreDetail; actions: StoreActions }) {
  const can = useStoreRowPermissions();
  const summary = toSummary(store);
  const { handlers } = actions;
  const busy = actions.pendingStoreId === store.id;
  const suspended = isSuspended(store);
  const live = !store.is_archived;

  const rows: Array<StatusRow | false> = [
    live && can.isSuperAdmin && {
      key: "test",
      title: "Test store",
      line: "Keeps it out of every total.",
      control: <Switch aria-label="Test store" checked={store.is_demo} disabled={busy} onCheckedChange={() => handlers.handleToggleDemo(summary)} className="h-7 w-12 [&>span]:size-6 data-[state=checked]:[&>span]:translate-x-5" />,
    },
    live && can.canManageAccountStatus && (suspended
      ? {
          key: "unsuspend",
          title: "Suspended",
          line: "The app is locked for everyone at this store once each device connects, until you unsuspend it.",
          control: <Button variant="outline" className={PLAIN} disabled={busy} onClick={() => handlers.handleUnsuspend(summary)}>Unsuspend</Button>,
        }
      : {
          key: "suspend",
          title: "Suspend",
          line: "Locks the app for everyone at this store the next time each device connects. You can undo this.",
          control: <Button variant="outline" className={DANGER} onClick={() => handlers.handleOpenSuspend(summary)}>Suspend</Button>,
        }),
    can.isSuperAdmin && (live
      ? {
          key: "archive",
          title: "Archive",
          line: "Hides the store and signs everyone out. Their plan isn't changed. You can bring it back.",
          control: <Button variant="outline" className={DANGER} onClick={() => handlers.handleArchive(summary)}>Archive</Button>,
        }
      : {
          key: "restore",
          title: "Bring back",
          line: "Shows the store again so everyone can sign back in and sync.",
          control: <Button variant="outline" className={PLAIN} onClick={() => handlers.handleRestore(summary)}>Bring back</Button>,
        }),
    can.isSuperAdmin && {
      key: "delete",
      title: "Delete for good",
      line: "Removes the store and all its records. This can't be undone.",
      control: <Button variant="outline" className={DANGER} onClick={() => handlers.handlePurge(summary)}>Delete</Button>,
    },
  ];
  const visible = rows.filter((row): row is StatusRow => Boolean(row));
  if (visible.length === 0) return null;

  return (
    <SectionCard title="Status">
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {visible.map((row) => (
          <li key={row.key} className="flex items-center justify-between gap-4 px-5 py-4 sm:px-6">
            <div className="min-w-0">
              <p className="font-semibold text-slate-900 dark:text-white">{row.title}</p>
              <p className="text-slate-500 dark:text-slate-400">{row.line}</p>
            </div>
            {row.control}
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}

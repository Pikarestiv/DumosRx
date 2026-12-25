"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ExternalLink, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StoreStatusChip } from "@/components/admin/stores/list/store-status-chip";
import { StoreRowActions } from "@/components/admin/stores/store-row-actions";
import { StoreRowSheet } from "@/components/admin/stores/store-row-sheet";
import { useStoreRowPermissions } from "@/hooks/use-store-menu-items";
import { isSuspended, storeSubtitle, toSummary } from "@/lib/admin/store-detail-summary";
import { whatsappLink } from "@/lib/storefront-product";
import { formatDateSafe } from "@/lib/utils/date-utils";
import type { StoreActions } from "@/hooks/use-store-actions";
import type { AdminStoreDetail } from "@/lib/types/admin-store-detail";

const CHIP = "inline-flex items-center whitespace-nowrap rounded-full bg-slate-100 px-2.5 py-1 text-sm font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300";
const ACTION = "h-11 flex-1 gap-2 rounded-xl font-semibold sm:flex-none dark:border-slate-800 dark:bg-slate-900";

export function StorePageHeader({ store, actions }: { store: AdminStoreDetail; actions: StoreActions }) {
  const router = useRouter();
  const can = useStoreRowPermissions();
  const summary = toSummary(store);
  const whatsapp = whatsappLink(store.owner_whatsapp);
  const canUse = can.canImpersonate && !store.is_archived && !isSuspended(store);
  const { place, since } = storeSubtitle(store);
  const menu = { store: summary, pendingStoreId: actions.pendingStoreId, router, surface: "detail" as const, ...actions.handlers };

  return (
    <header className="space-y-3">
      <Link href="/admin/stores/" className="-ml-1 inline-flex min-h-11 items-center gap-1 font-medium text-indigo-600 hover:underline dark:text-indigo-400">
        <ChevronLeft className="h-4 w-4" aria-hidden />
        Stores
      </Link>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="break-words font-serif text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl dark:text-white">{store.name}</h1>
            <StoreStatusChip row={summary} />
            {store.is_demo && <span className={CHIP}>Test store</span>}
            {store.is_archived && <span className={CHIP}>Archived {formatDateSafe(store.archived_at, "dd/MM/yyyy", "")}</span>}
          </div>
          <p className="mt-1 text-slate-500 dark:text-slate-400">
            {place}
            {place && since && <span className="hidden sm:inline"> · </span>}
            {since && <span className="block sm:inline">{since}</span>}
          </p>
        </div>
        <div className="flex items-center gap-3 lg:shrink-0">
          {whatsapp && (
            <Button asChild variant="outline" className={ACTION}>
              <a href={whatsapp} target="_blank" rel="noopener noreferrer" aria-label="WhatsApp owner">
                <MessageCircle className="h-4 w-4" aria-hidden />
                <span className="sm:hidden">WhatsApp</span>
                <span className="hidden sm:inline">WhatsApp owner</span>
              </a>
            </Button>
          )}
          {canUse && (
            <Button variant="outline" className={ACTION} aria-label="Use as this store" onClick={() => actions.handlers.handleImpersonate(summary)}>
              <ExternalLink className="h-4 w-4" aria-hidden />
              <span className="sm:hidden">Use as store</span>
              <span className="hidden sm:inline">Use as this store</span>
            </Button>
          )}
          <div className="hidden sm:block">
            <StoreRowActions {...menu} />
          </div>
          <div className="sm:hidden">
            <StoreRowSheet {...menu} />
          </div>
        </div>
      </div>
    </header>
  );
}

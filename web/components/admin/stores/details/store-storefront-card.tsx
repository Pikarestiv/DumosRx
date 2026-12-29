"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Copy, ExternalLink } from "lucide-react";

import { CARD_SURFACE } from "./store-page-primitives";
import { StorefrontOptInStatus } from "./storefront-opt-in-status";
import { StorefrontRebuildButton } from "./storefront-rebuild-button";
import { Button, buttonVariants } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useSetStoreStorefrontMutation } from "@/lib/api/admin-hooks";
import { MOBILE_SHEET_DIALOG } from "@/lib/admin/mobile-sheet-dialog";
import { STOREFRONT_BASE_URL } from "@/lib/constants";
import { checkHasPermission, checkIsSuperAdmin, useAdminAuthStore } from "@/lib/store/use-admin-auth-store";
import type { AdminStoreDetail } from "@/lib/types/admin";
import { formatDateSafe } from "@/lib/utils/date-utils";
import { cn } from "@/lib/utils";

const SLUG_INPUT_ID = "storefront-slug";
const errorText = (error: unknown, fallback: string) => (error instanceof Error && error.message ? error.message : fallback);

export function storefrontStatusLine(storefront: AdminStoreDetail["storefront"]): string {
  if (!storefront.online_store_enabled) return "Off. Customers can't order online. Its pages stay up until the next rebuild.";
  if (storefront.pending_rebuild) return `Saved changes go live at the next rebuild (changed ${storefront.dirty_since ?? "recently"}).`;
  const at = formatDateSafe(storefront.last_published_at, "dd/MM/yyyy HH:mm", "");
  return at ? `Live and up to date. Last updated ${at}.` : "Live and up to date.";
}

export function StoreStorefrontCard({ store }: { store: AdminStoreDetail }) {
  const { user } = useAdminAuthStore();
  const setStorefront = useSetStoreStorefrontMutation();
  const canManage = checkHasPermission(user, "manage_account_status");
  const { online_store_enabled: enabled, store_slug: slug, brand_slug: brandSlug, branch_slug: branchSlug } = store.storefront;
  const path = slug ?? (brandSlug ? `${brandSlug}/${branchSlug ?? ""}` : null);
  const address = path ? `${STOREFRONT_BASE_URL}/${path}` : null;
  const url = address ? `https://${address}` : null;

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);

  const setEnabled = (next: boolean) =>
    setStorefront.mutate(
      { id: store.id, enabled: next },
      {
        onSuccess: () => toast.success(next ? "The online store is on" : "The online store is off"),
        onError: (error) => toast.error(errorText(error, "Could not change the online store")),
      },
    );

  const submit = (storeSlug: string) =>
    setStorefront.mutate(
      { id: store.id, enabled, storeSlug },
      {
        onSuccess: () => {
          setEditing(false);
          toast.success("Storefront address saved");
        },
        onError: (error) => toast.error(errorText(error, "Could not save the storefront address")),
      },
    );

  const saveDraft = () => {
    const next = draft.trim();
    if (!next || next === slug) return;
    if (slug) setConfirmReplace(true);
    else submit(next);
  };

  const copyLink = () => {
    if (!url) return;
    navigator.clipboard.writeText(url).then(
      () => toast.success("Link copied"),
      () => toast.error("Could not copy the link"),
    );
  };

  return (
    <section aria-labelledby="online-store-title" className={cn(CARD_SURFACE, "space-y-4 p-5 sm:p-6")}>
      <div className="flex items-center justify-between gap-3">
        <h2 id="online-store-title" className="text-xl font-bold text-slate-900 dark:text-white">
          Online store
        </h2>
        <span className="inline-flex items-center gap-3 font-medium text-slate-900 dark:text-slate-100">
          {enabled ? "On" : "Off"}
          {canManage ? (
            <Switch
              checked={enabled}
              disabled={setStorefront.isPending}
              aria-label="Online store on"
              onCheckedChange={(next) => (next ? setEnabled(true) : setConfirmOff(true))}
            />
          ) : null}
        </span>
      </div>

      {editing ? (
        <div className="space-y-2">
          <label htmlFor={SLUG_INPUT_ID} className="text-sm font-medium text-slate-900 dark:text-slate-100">
            Storefront address
          </label>
          <Input id={SLUG_INPUT_ID} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="corner-pharmacy" className="h-11 font-mono text-sm" />
          <div className="flex gap-2">
            <Button className="h-11" onClick={saveDraft} disabled={setStorefront.isPending}>
              Save address
            </Button>
            <Button className="h-11" variant="outline" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            {url ? (
              <a href={url} target="_blank" rel="noopener noreferrer" className="break-all text-lg font-semibold text-indigo-600 hover:underline dark:text-indigo-400">
                {address}
              </a>
            ) : (
              <p className="font-semibold text-slate-900 dark:text-slate-100">No address yet</p>
            )}
            <p className="text-slate-500 dark:text-slate-400">{storefrontStatusLine(store.storefront)}</p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center lg:shrink-0">
            {url ? (
              <div className="grid grid-cols-2 gap-3 sm:flex">
                <a href={url} target="_blank" rel="noopener noreferrer" className={cn(buttonVariants({ variant: "outline" }), "h-11")}>
                  <ExternalLink className="mr-2 h-4 w-4" />
                  Open
                </a>
                <Button variant="outline" className="h-11" onClick={copyLink}>
                  <Copy className="mr-2 h-4 w-4" />
                  Copy link
                </Button>
              </div>
            ) : null}
            {canManage && (slug || !brandSlug) ? (
              <button
                type="button"
                onClick={() => {
                  setDraft(slug ?? "");
                  setEditing(true);
                }}
                className="min-h-11 w-fit font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
              >
                {slug ? "Change address" : "Set address"}
              </button>
            ) : null}
          </div>
        </div>
      )}

      <StorefrontOptInStatus store={store} canManage={canManage} />
      {checkIsSuperAdmin(user?.role) ? <StorefrontRebuildButton /> : null}

      <ConfirmDialog
        open={confirmReplace}
        onOpenChange={setConfirmReplace}
        className={MOBILE_SHEET_DIALOG}
        title="Change the storefront address?"
        description={`Customers reach this store at ${address}. That link will stop working as soon as the address changes, including anywhere the owner has shared or printed it. A store's address can only be changed once every 6 months.`}
        confirmLabel="Change the address"
        onConfirm={() => submit(draft.trim())}
      />
      <ConfirmDialog
        open={confirmOff}
        onOpenChange={setConfirmOff}
        className={MOBILE_SHEET_DIALOG}
        title={`Turn off ${store.name}'s online store?`}
        description="Customers can't order from it until it's back on. Its pages stay up until the next rebuild. Open orders stay, and customers can still track them."
        confirmLabel="Turn it off"
        onConfirm={() => setEnabled(false)}
      />
    </section>
  );
}

"use client";

import { useState, type KeyboardEvent } from "react";
import { Minus, Plus } from "lucide-react";

import { useStorefrontI18n } from "@/components/storefront/storefront-i18n-provider";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { CartAddonItem } from "@/lib/store/use-cart-store";
import { toDisplayTitle } from "@/lib/storefront-display";
import { isOrderableSize, isPriceOnRequest } from "@/lib/storefront-product";
import type { StorefrontAddonOption, StorefrontProduct } from "@/lib/types/storefront";
import { cn } from "@/lib/utils";

const ARROW_STEPS = new Map([
  ["ArrowRight", 1],
  ["ArrowDown", 1],
  ["ArrowLeft", -1],
  ["ArrowUp", -1],
]);

interface AddonPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  productId: string;
  displayName: string;
  unitPrice: number;
  addons: StorefrontAddonOption[];
  currency?: string | null;
  sizes?: StorefrontProduct[];
  onConfirm: (selectedAddons: CartAddonItem[], quantity: number, size?: StorefrontProduct) => void;
}

export function AddonPickerDialog({
  open,
  onOpenChange,
  productId,
  displayName,
  unitPrice,
  addons: fixedAddons,
  currency,
  sizes,
  onConfirm,
}: AddonPickerDialogProps) {
  const { t, money } = useStorefrontI18n();
  const sessionKey = `${open}:${productId}`;
  const fresh = { key: sessionKey, quantity: 1, counts: {}, sizeId: null };
  const [state, setState] = useState<{
    key: string;
    quantity: number;
    counts: Record<string, number>;
    sizeId: string | null;
  }>(fresh);

  const active = state.key === sessionKey ? state : fresh;
  const countsMap = new Map(Object.entries(active.counts));
  const orderableSizes = sizes?.filter(isOrderableSize) ?? [];
  const chosenSize = orderableSizes.find((size) => size.id === active.sizeId);
  const focusableSizeId = chosenSize?.id ?? orderableSizes[0]?.id;
  const addons = sizes ? (chosenSize?.addons ?? []) : fixedAddons;
  const basePrice = sizes ? Number(chosenSize?.selling_price ?? 0) : unitPrice;
  const needsSize = Boolean(sizes) && !chosenSize;

  const setAddonCount = (addonId: string, delta: number) => {
    const current = countsMap.get(addonId) ?? 0;
    const next = Math.max(0, current + delta);
    const updated = new Map(countsMap);
    updated.set(addonId, next);
    setState({ ...active, counts: Object.fromEntries(updated) });
  };

  const moveSize = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = ARROW_STEPS.get(event.key);
    const count = orderableSizes.length;
    if (count === 0 || (step === undefined && event.key !== "Home" && event.key !== "End")) return;
    event.preventDefault();
    const current = orderableSizes.findIndex((size) => size.id === focusableSizeId);
    const index = event.key === "Home" ? 0 : event.key === "End" ? count - 1 : (current + (step ?? 0) + count) % count;
    const next = orderableSizes[index];
    setState({ ...active, sizeId: next.id });
    event.currentTarget.querySelector<HTMLElement>(`[data-size-id="${CSS.escape(next.id)}"]`)?.focus();
  };

  const setQuantity = (next: number) => {
    if (next < 1) return;
    setState({ ...active, quantity: next });
  };

  const addonsPerUnit = addons.reduce((sum, addon) => {
    const perUnit = countsMap.get(addon.id) ?? 0;
    const effectivePrice = Number(addon.effective_price);
    return perUnit > 0 ? sum + effectivePrice * perUnit : sum;
  }, 0);
  const total = (basePrice + addonsPerUnit) * active.quantity;

  const handleConfirm = () => {
    if (needsSize) return;
    const selected: CartAddonItem[] = [];
    for (const addon of addons) {
      const perUnitQuantity = countsMap.get(addon.id) ?? 0;
      if (perUnitQuantity <= 0 || !addon.is_available || !addon.in_stock) continue;
      selected.push({
        productId: addon.id,
        name: addon.name,
        price: Number(addon.effective_price),
        perUnitQuantity,
      });
    }
    onConfirm(selected, active.quantity, chosenSize);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t(sizes && addons.length === 0 ? "sizes.dialog.title" : "addons.dialog.title", { name: displayName })}</DialogTitle>
          <DialogDescription>
            {t(needsSize ? "sizes.dialog.pickSize" : sizes && addons.length === 0 ? "sizes.dialog.noExtras" : "addons.dialog.subtitle")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-1">
          {sizes ? (
            <div role="radiogroup" aria-label={t("sizes.label")} onKeyDown={moveSize} className="flex flex-wrap gap-2 border-b pb-3">
              {sizes.map((size) => {
                const checked = size.id === chosenSize?.id;
                return (
                  <button
                    key={size.id}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    data-size-id={size.id}
                    tabIndex={size.id === focusableSizeId ? 0 : -1}
                    disabled={!isOrderableSize(size)}
                    onClick={() => setState({ ...active, sizeId: size.id })}
                    className={cn(
                      "flex min-h-11 flex-col items-start rounded-xl border px-3 py-1.5 text-left disabled:cursor-not-allowed disabled:opacity-40",
                      checked ? "border-current font-semibold" : "border-slate-200 dark:border-slate-800",
                    )}
                  >
                    <span className="text-sm leading-snug">{toDisplayTitle(size.strength?.trim() || size.name)}</span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {isPriceOnRequest(size.selling_price) ? t("card.priceOnRequest") : money(Number(size.selling_price), currency)}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}
          {addons.map((addon) => {
            const label = toDisplayTitle(addon.name);
            const selectable = addon.is_available && addon.in_stock;
            const perUnit = countsMap.get(addon.id) ?? 0;

            return (
              <div
                key={addon.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3 py-2.5 dark:border-slate-800"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium leading-snug">{label}</p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    +{money(Number(addon.effective_price), currency)}
                    {!selectable ? ` · ${t("addons.soldOut")}` : ""}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-8 w-8"
                    aria-label={t("addons.decrease", { name: label })}
                    disabled={!selectable || perUnit <= 0}
                    onClick={() => setAddonCount(addon.id, -1)}
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </Button>
                  <span className="w-6 text-center text-sm tabular-nums">{perUnit}</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-8 w-8"
                    aria-label={t("addons.increase", { name: label })}
                    disabled={!selectable}
                    onClick={() => setAddonCount(addon.id, 1)}
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            );
          })}

          <div className="flex items-center justify-between border-t pt-3">
            <span className="text-sm font-medium">{t("addons.quantity")}</span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-8 w-8"
                aria-label={t("addons.decreaseQuantity")}
                disabled={active.quantity <= 1}
                onClick={() => setQuantity(active.quantity - 1)}
              >
                <Minus className="h-3.5 w-3.5" />
              </Button>
              <span className="w-6 text-center text-sm font-medium tabular-nums">{active.quantity}</span>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-8 w-8"
                aria-label={t("addons.increaseQuantity")}
                onClick={() => setQuantity(active.quantity + 1)}
              >
                <Plus className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </div>

        <DialogFooter className="gap-2 sm:justify-end">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t("addons.cancel")}
          </Button>
          <Button type="button" onClick={handleConfirm} disabled={needsSize}>
            {needsSize ? t("sizes.choose") : t("addons.confirm", { total: money(total, currency) })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

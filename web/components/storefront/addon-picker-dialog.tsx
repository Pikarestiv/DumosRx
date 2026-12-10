"use client";

import { useState } from "react";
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
import type { StorefrontAddonOption } from "@/lib/types/storefront";

interface AddonPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  productId: string;
  displayName: string;
  unitPrice: number;
  addons: StorefrontAddonOption[];
  currency?: string | null;
  onConfirm: (selectedAddons: CartAddonItem[], quantity: number) => void;
}

export function AddonPickerDialog({
  open,
  onOpenChange,
  productId,
  displayName,
  unitPrice,
  addons,
  currency,
  onConfirm,
}: AddonPickerDialogProps) {
  const { t, money } = useStorefrontI18n();
  const sessionKey = `${open}:${productId}`;
  const [state, setState] = useState<{
    key: string;
    quantity: number;
    counts: Record<string, number>;
  }>({ key: sessionKey, quantity: 1, counts: {} });

  const active = state.key === sessionKey ? state : { key: sessionKey, quantity: 1, counts: {} };
  const countsMap = new Map(Object.entries(active.counts));

  const setAddonCount = (addonId: string, delta: number) => {
    const current = countsMap.get(addonId) ?? 0;
    const next = Math.max(0, current + delta);
    const updated = new Map(countsMap);
    updated.set(addonId, next);
    setState({
      key: sessionKey,
      quantity: active.quantity,
      counts: Object.fromEntries(updated),
    });
  };

  const setQuantity = (next: number) => {
    if (next < 1) return;
    setState({ key: sessionKey, quantity: next, counts: active.counts });
  };

  const addonsPerUnit = addons.reduce((sum, addon) => {
    const perUnit = countsMap.get(addon.id) ?? 0;
    const effectivePrice = Number(addon.effective_price);
    return perUnit > 0 ? sum + effectivePrice * perUnit : sum;
  }, 0);
  const total = (unitPrice + addonsPerUnit) * active.quantity;

  const handleConfirm = () => {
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
    onConfirm(selected, active.quantity);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("addons.dialog.title", { name: displayName })}</DialogTitle>
          <DialogDescription>{t("addons.dialog.subtitle")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-1">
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
          <Button type="button" onClick={handleConfirm}>
            {t("addons.confirm", { total: money(total, currency) })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

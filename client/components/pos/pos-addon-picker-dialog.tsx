"use client";

import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { ResponsiveModal } from "@/components/ui/responsive-modal";
import type { ResolvedProductAddon } from "@/lib/db/queries/product-addons";
import type { Product, SelectedAddonInput } from "@/lib/hooks/use-pos-cart";
import { formatCurrency } from "@/lib/utils";
import { roundMoney } from "@/lib/utils/pos-calculations";

interface PosAddonPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  product: Product | null;
  addons: ResolvedProductAddon[];
  catalogProducts: Product[];
  currencyCode?: string;
  canSellWithoutStock: boolean;
  onConfirm: (selectedAddons: SelectedAddonInput[], parentQuantity: number) => void;
}

export function PosAddonPickerDialog({
  open,
  onOpenChange,
  product,
  addons,
  catalogProducts,
  currencyCode,
  canSellWithoutStock,
  onConfirm,
}: PosAddonPickerDialogProps) {
  const sessionKey = `${open}:${product?.id ?? "none"}`;
  const [state, setState] = useState<{
    key: string;
    parentQty: number;
    counts: Record<string, number>;
  }>({ key: sessionKey, parentQty: 1, counts: {} });

  const activeState =
    state.key === sessionKey ? state : { key: sessionKey, parentQty: 1, counts: {} };
  const parentQty = activeState.parentQty;
  const counts = activeState.counts;

  if (!product) return null;

  const catalogMap = new Map(catalogProducts.map((item) => [item.id, item]));

  const updateAddonCount = (addonId: string, delta: number, maxPerUnit: number | null) => {
    const current = counts[addonId] ?? 0;
    const nextVal = Math.max(0, current + delta);
    if (maxPerUnit !== null && nextVal > maxPerUnit) return;
    setState({
      key: sessionKey,
      parentQty,
      counts: { ...counts, [addonId]: nextVal },
    });
  };

  const updateParentQty = (nextQty: number) => {
    if (nextQty < 1) return;
    if (product.track_stock !== false && !canSellWithoutStock && nextQty > product.stock) return;
    const adjustedCounts: Record<string, number> = { ...counts };
    for (const link of addons) {
      const cat = catalogMap.get(link.addon_product_id);
      const tracked = cat ? cat.track_stock !== false : link.addon_track_stock;
      const stock = cat ? cat.stock : link.addon_stock;
      if (tracked && !canSellWithoutStock && (adjustedCounts[link.addon_product_id] ?? 0) * nextQty > stock) {
        adjustedCounts[link.addon_product_id] = Math.floor(stock / nextQty);
      }
    }
    setState({ key: sessionKey, parentQty: nextQty, counts: adjustedCounts });
  };

  const addonsTotal = addons.reduce((sum, link) => {
    const perUnit = counts[link.addon_product_id] ?? 0;
    if (perUnit <= 0) return sum;
    return sum + roundMoney(link.effective_price * perUnit * parentQty);
  }, 0);
  const grandTotal = roundMoney(product.unit_price * parentQty + addonsTotal);

  const handleConfirm = () => {
    const selected: SelectedAddonInput[] = [];
    for (const link of addons) {
      const perUnit = counts[link.addon_product_id] ?? 0;
      if (perUnit <= 0) continue;
      const catalogProd = catalogMap.get(link.addon_product_id) ?? {
        id: link.addon_product_id,
        name: link.addon_name,
        generic_name: "",
        strength: link.addon_strength || "",
        unit_price: link.addon_selling_price,
        stock: link.addon_stock,
        reorder_level: 0,
        cost_price: link.addon_track_stock ? 0 : (link.addon_default_cost_price ?? null),
        barcode: "",
        batch_number: "",
        track_stock: link.addon_track_stock,
        is_available: link.addon_is_available,
        is_addon: true,
      };
      selected.push({
        product: catalogProd,
        per_unit_qty: perUnit,
        price_override: link.price_override,
      });
    }
    onConfirm(selected, parentQty);
  };

  return (
    <ResponsiveModal
      open={open}
      onOpenChange={onOpenChange}
      title={product.name}
      description={`Configure item quantity and optional add-ons (${formatCurrency(product.unit_price, currencyCode)} each)`}
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 px-3.5 py-2.5">
          <div>
            <p className="text-sm font-semibold capitalize">{product.name}</p>
            <p className="text-xs text-muted-foreground">
              {formatCurrency(product.unit_price, currencyCode)} each
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-8 w-8"
              aria-label={`Decrease ${product.name} quantity`}
              disabled={parentQty <= 1}
              onClick={() => updateParentQty(parentQty - 1)}
            >
              <Minus className="h-3.5 w-3.5" />
            </Button>
            <span className="w-8 text-center text-sm font-semibold">{parentQty}</span>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-8 w-8"
              aria-label={`Increase ${product.name} quantity`}
              disabled={
                product.track_stock !== false &&
                !canSellWithoutStock &&
                parentQty >= product.stock
              }
              onClick={() => updateParentQty(parentQty + 1)}
            >
              <Plus className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>

        <div className="space-y-2 max-h-[45vh] overflow-y-auto pr-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Add-ons (per item)
          </p>
          {addons.map((link) => {
            const cat = catalogMap.get(link.addon_product_id);
            const isAvailable = cat ? cat.is_available !== false : link.addon_is_available;
            const tracked = cat ? cat.track_stock !== false : link.addon_track_stock;
            const stock = cat ? cat.stock : link.addon_stock;
            const outOfStock = tracked && stock <= 0 && !canSellWithoutStock;
            const disabled = !isAvailable || outOfStock;
            const perUnit = counts[link.addon_product_id] ?? 0;
            const maxPerUnit =
              tracked && !canSellWithoutStock ? Math.floor(stock / parentQty) : null;

            return (
              <div
                key={link.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-medium capitalize truncate">{link.addon_name}</p>
                    {!isAvailable && (
                      <span className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-destructive/10 text-destructive">
                        Unavailable
                      </span>
                    )}
                    {isAvailable && outOfStock && (
                      <span className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300">
                        Out of stock
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {formatCurrency(link.effective_price, currencyCode)} per item
                    {perUnit > 0 ? ` · Total qty: ${perUnit * parentQty}` : ""}
                  </p>
                </div>

                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-7 w-7"
                    aria-label={`Decrease ${link.addon_name} quantity`}
                    disabled={disabled || perUnit <= 0}
                    onClick={() => updateAddonCount(link.addon_product_id, -1, maxPerUnit)}
                  >
                    <Minus className="h-3 w-3" />
                  </Button>
                  <span className="w-6 text-center text-xs font-semibold">{perUnit}</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-7 w-7"
                    aria-label={`Increase ${link.addon_name} quantity`}
                    disabled={disabled || (maxPerUnit !== null && perUnit >= maxPerUnit)}
                    onClick={() => updateAddonCount(link.addon_product_id, 1, maxPerUnit)}
                  >
                    <Plus className="h-3 w-3" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>

        <DialogFooter className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="text-sm font-semibold">
            Total: {formatCurrency(grandTotal, currencyCode)}
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="button" onClick={handleConfirm}>
              Add to cart
            </Button>
          </div>
        </DialogFooter>
      </div>
    </ResponsiveModal>
  );
}

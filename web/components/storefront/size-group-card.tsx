"use client";

import { useState, type MouseEvent } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";

import { AddonPickerDialog } from "@/components/storefront/addon-picker-dialog";
import { CategoryTile } from "@/components/storefront/category-tile";
import { useStorefrontI18n } from "@/components/storefront/storefront-i18n-provider";
import { useCart, type CartAddonItem } from "@/lib/store/use-cart-store";
import { toDisplayTitle } from "@/lib/storefront-display";
import { isOrderableSize, nameWithSize } from "@/lib/storefront-product";
import { ADD_BUTTON, CARD_SURFACE, FOCUS_RING, PRICE_FONT } from "@/lib/storefront-styles";
import type { StorefrontProduct } from "@/lib/types/storefront";
import { cn } from "@/lib/utils";

interface SizeGroupCardProps {
  product: StorefrontProduct;
  storeSlug: string;
  currency?: string | null;
  storeType?: string | null;
  className?: string;
}

type Picker = { mode: "sizes" } | { mode: "extras"; size: StorefrontProduct } | null;

const sizeLabel = (size: StorefrontProduct) => toDisplayTitle(size.strength?.trim() || size.name);

export function SizeGroupCard({ product, storeSlug, currency, storeType, className }: SizeGroupCardProps) {
  const { t, money } = useStorefrontI18n();
  const cart = useCart(storeSlug);
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [picker, setPicker] = useState<Picker>(null);

  const sizes = product.sizes ?? [];
  const title = toDisplayTitle(product.variant_group || product.name);
  const chosen = sizes.find((size) => size.id === chosenId);
  const orderable = sizes.filter(isOrderableSize);
  const lowest = Math.min(...(orderable.length ? orderable : sizes).map((size) => Number(size.selling_price)));
  const image = sizes.map((size) => size.image_url ?? size.image).find(Boolean) ?? null;
  const soldOut = orderable.length === 0;

  const addSize = (size: StorefrontProduct, addons: CartAddonItem[] = [], quantity = 1) => {
    const line = { id: size.id, name: nameWithSize(size.name, size.strength, storeType), price: Number(size.selling_price), quantity };
    cart.addItem(addons.length > 0 ? { ...line, productId: size.id, addons } : line);
    toast.success(t("card.added", { name: nameWithSize(toDisplayTitle(size.name), size.strength, storeType) }));
  };

  const stop = (event: MouseEvent) => event.stopPropagation();

  const handleAdd = (event: MouseEvent) => {
    stop(event);
    if (!chosen) setPicker({ mode: "sizes" });
    else if (chosen.addons?.length) setPicker({ mode: "extras", size: chosen });
    else addSize(chosen);
  };

  const openSizes = () => {
    if (!soldOut) setPicker({ mode: "sizes" });
  };

  const extrasSize = picker?.mode === "extras" ? picker.size : null;

  return (
    <>
      <article className={cn("flex h-full cursor-pointer flex-col", CARD_SURFACE, className)} onClick={openSizes}>
        <CategoryTile category={product.category?.name} image={image} alt={title} productName={title} />
        <div className="flex flex-1 flex-col gap-3 p-3 sm:p-4">
          <h3 className="line-clamp-2 text-sm font-medium leading-snug sm:text-base">{title}</h3>
          <div role="group" aria-label={t("sizes.label")} className="flex flex-wrap gap-1.5">
            {sizes.map((size) => (
              <button
                key={size.id}
                type="button"
                aria-pressed={size.id === chosenId}
                disabled={!isOrderableSize(size)}
                onClick={(event) => {
                  stop(event);
                  setChosenId(size.id);
                }}
                className={cn(
                  "min-h-8 rounded-full border px-3 text-xs font-medium disabled:cursor-not-allowed disabled:line-through disabled:opacity-40",
                  size.id === chosenId ? "border-current bg-black/5" : "border-black/15",
                  FOCUS_RING,
                )}
              >
                {sizeLabel(size)}
              </button>
            ))}
          </div>
          <div className="mt-auto flex items-end justify-between gap-2">
            <div className="min-w-0">
              <p className={cn("text-base sm:text-lg", PRICE_FONT)}>
                {chosen ? money(Number(chosen.selling_price), currency) : t("card.fromPrice", { price: money(lowest, currency) })}
              </p>
              {soldOut && <p className="text-xs text-slate-600">{t("stock.out.restaurant")}</p>}
            </div>
            <button
              type="button"
              aria-label={t("card.add.aria", { name: chosen ? nameWithSize(title, chosen.strength, storeType) : title })}
              disabled={soldOut}
              onClick={handleAdd}
              className={ADD_BUTTON}
            >
              <Plus className="h-5 w-5" />
            </button>
          </div>
        </div>
      </article>
      <AddonPickerDialog
        open={picker !== null}
        onOpenChange={(open) => {
          if (!open) setPicker(null);
        }}
        productId={extrasSize?.id ?? product.id}
        displayName={extrasSize ? nameWithSize(title, extrasSize.strength, storeType) : title}
        unitPrice={Number(extrasSize?.selling_price ?? 0)}
        addons={extrasSize?.addons ?? []}
        sizes={picker?.mode === "sizes" ? sizes : undefined}
        currency={currency}
        onConfirm={(addons, quantity, size) => {
          const target = size ?? extrasSize;
          if (target) addSize(target, addons, quantity);
        }}
      />
    </>
  );
}

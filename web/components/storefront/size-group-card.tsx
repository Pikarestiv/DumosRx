"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";

import { AddonPickerDialog } from "@/components/storefront/addon-picker-dialog";
import { AskPriceLink } from "@/components/storefront/ask-price-link";
import { CategoryTile } from "@/components/storefront/category-tile";
import { useStorefrontI18n } from "@/components/storefront/storefront-i18n-provider";
import { useCart, type CartAddonItem } from "@/lib/store/use-cart-store";
import { toDisplayTitle } from "@/lib/storefront-display";
import { isOrderableSize, isPriceOnRequest, nameWithSize, stockHint, stockHintLabel } from "@/lib/storefront-product";
import { ADD_BUTTON, CARD_SURFACE, FOCUS_RING, PRICE_FONT, STOCK_HINT_STYLE } from "@/lib/storefront-styles";
import type { StorefrontProduct } from "@/lib/types/storefront";
import { cn } from "@/lib/utils";

interface SizeGroupCardProps {
  product: StorefrontProduct;
  storeSlug: string;
  currency?: string | null;
  whatsapp?: string | null;
  phone?: string | null;
  storeType?: string | null;
  className?: string;
}

type Picker = { mode: "sizes" } | { mode: "extras"; size: StorefrontProduct } | null;

const sizeLabel = (size: StorefrontProduct) => toDisplayTitle(size.strength?.trim() || size.name);
const onRequest = (size: StorefrontProduct) => isPriceOnRequest(size.selling_price);

export function SizeGroupCard({ product, storeSlug, currency, whatsapp, phone, storeType, className }: SizeGroupCardProps) {
  const { t, money } = useStorefrontI18n();
  const cart = useCart(storeSlug);
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [picker, setPicker] = useState<Picker>(null);

  const sizes = product.sizes ?? [];
  const title = toDisplayTitle(product.variant_group || product.name);
  const orderable = sizes.filter(isOrderableSize);
  const chosen = orderable.find((size) => size.id === chosenId);
  const priced = sizes.filter((size) => !onRequest(size));
  const lowest = Math.min(...(orderable.length ? orderable : priced).map((size) => Number(size.selling_price)));
  const noPrice = priced.length === 0;
  const image = sizes.map((size) => size.image_url ?? size.image).find(Boolean) ?? null;
  const askOnly = orderable.length === 0 && sizes.some((size) => onRequest(size) && stockHint(size).kind !== "out");
  const soldOut = orderable.length === 0 && !askOnly;
  const hint = chosen ? stockHint(chosen) : soldOut ? ({ kind: "out" } as const) : null;
  const unavailable = sizes.every((size) => size.is_available === false);

  const addSize = (size: StorefrontProduct, addons: CartAddonItem[] = [], quantity = 1) => {
    const line = { id: size.id, name: nameWithSize(size.name, size.strength, storeType), price: Number(size.selling_price), quantity };
    cart.addItem(addons.length > 0 ? { ...line, productId: size.id, addons } : line);
    toast.success(t("card.added", { name: nameWithSize(toDisplayTitle(size.name), size.strength, storeType) }));
  };

  const handleAdd = () => {
    if (!chosen) setPicker({ mode: "sizes" });
    else if (chosen.addons?.length) setPicker({ mode: "extras", size: chosen });
    else addSize(chosen);
  };

  const extrasSize = picker?.mode === "extras" ? picker.size : null;

  return (
    <>
      <article className={cn("relative flex h-full flex-col", CARD_SURFACE, className)}>
        <CategoryTile category={product.category?.name} image={image} alt={title} productName={title} />
        <div className="flex flex-1 flex-col gap-3 p-3 sm:p-4">
          <h3 className="line-clamp-2 text-sm font-medium leading-snug sm:text-base">
            {orderable.length > 0 ? (
              <button
                type="button"
                onClick={() => setPicker({ mode: "sizes" })}
                className={cn("text-left after:absolute after:inset-0 after:content-['']", FOCUS_RING)}
              >
                {title}
              </button>
            ) : (
              title
            )}
          </h3>
          <div role="group" aria-label={t("sizes.label")} className="relative z-10 flex flex-wrap gap-1.5">
            {sizes.map((size) => (
              <button
                key={size.id}
                type="button"
                aria-pressed={size.id === chosen?.id}
                disabled={!isOrderableSize(size)}
                onClick={() => setChosenId(size.id)}
                className={cn(
                  "min-h-8 rounded-full border px-3 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-40",
                  !onRequest(size) && "disabled:line-through",
                  size.id === chosen?.id ? "border-current bg-black/5" : "border-black/15",
                  FOCUS_RING,
                )}
              >
                {sizeLabel(size)}
                {onRequest(size) && <span className="sr-only"> · {t("card.priceOnRequest")}</span>}
              </button>
            ))}
          </div>
          <div className="relative z-10 mt-auto flex items-end justify-between gap-2">
            <div className="min-w-0">
              <p className={cn("text-base sm:text-lg", askOnly || noPrice ? "text-sm" : PRICE_FONT)}>
                {askOnly || noPrice
                  ? t("card.priceOnRequest")
                  : chosen
                    ? money(Number(chosen.selling_price), currency)
                    : t("card.fromPrice", { price: money(lowest, currency) })}
              </p>
              {hint && hint.kind !== "unknown" && (
                <p className={cn("text-xs", STOCK_HINT_STYLE[hint.kind])}>{stockHintLabel(t, hint, storeType, chosen ? false : unavailable)}</p>
              )}
            </div>
            {askOnly ? (
              <AskPriceLink name={title} whatsapp={whatsapp} phone={phone} />
            ) : (
              <button
                type="button"
                aria-label={t("card.add.aria", { name: chosen ? nameWithSize(title, chosen.strength, storeType) : title })}
                disabled={soldOut}
                onClick={handleAdd}
                className={ADD_BUTTON}
              >
                <Plus className="h-5 w-5" />
              </button>
            )}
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

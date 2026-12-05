"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";

import { AddonPickerDialog } from "@/components/storefront/addon-picker-dialog";

import { useStorefrontI18n } from "@/components/storefront/storefront-i18n-provider";
import { CategoryTile } from "@/components/storefront/category-tile";
import { useCart, type CartAddonItem } from "@/lib/store/use-cart-store";
import { toDisplayTitle } from "@/lib/storefront-display";
import { isPriceOnRequest, nameWithSize, phoneLink, stockHint, whatsappLink, type StockHint } from "@/lib/storefront-product";
import { ADD_BUTTON, CARD_SURFACE, FOCUS_RING, PRICE_FONT } from "@/lib/storefront-styles";
import type { StorefrontProduct } from "@/lib/types/storefront";
import { cn } from "@/lib/utils";

interface ProductCardProps {
  product: StorefrontProduct;
  storeSlug: string;
  currency?: string | null;
  whatsapp?: string | null;
  phone?: string | null;
  storeType?: string | null;
  className?: string;
}

const HINT_STYLE: Record<StockHint["kind"], string> = {
  in: "text-emerald-700",
  low: "text-amber-700",
  out: "text-slate-600",
  unknown: "",
};

export function ProductCard({ product, storeSlug, currency, whatsapp, phone, storeType, className }: ProductCardProps) {
  const { t, money } = useStorefrontI18n();
  const cart = useCart(storeSlug);
  const isRestaurant = storeType === "restaurant";
  const hintLabel = (hint: StockHint): string => {
    if (hint.kind === "in") return t(isRestaurant ? "stock.in.restaurant" : "stock.in");
    if (hint.kind === "low") return t("stock.low", { count: hint.left });
    if (hint.kind === "out" && isRestaurant) return t("stock.out.restaurant");
    if (hint.kind === "out") return t(product.is_available === false ? "stock.unavailable" : "stock.out");
    return "";
  };
  const displayName = nameWithSize(toDisplayTitle(product.name), product.strength, storeType);
  const price = parseFloat(String(product.selling_price));
  const onRequest = isPriceOnRequest(product.selling_price);
  const hint = stockHint(product);
  const askLink = onRequest ? whatsappLink(whatsapp, t("card.askMessage", { name: displayName })) : null;
  const callLink = onRequest && !askLink ? phoneLink(phone) : null;

  const [pickerOpen, setPickerOpen] = useState(false);
  const addons = product.addons ?? [];

  const handleConfirmAddons = (selectedAddons: CartAddonItem[], quantity: number) => {
    const cartName = nameWithSize(product.name, product.strength, storeType);
    if (selectedAddons.length > 0) {
      cart.addItem({ id: product.id, productId: product.id, name: cartName, price, quantity, addons: selectedAddons });
    } else {
      cart.addItem({ id: product.id, name: cartName, price, quantity });
    }
    toast.success(t("card.added", { name: displayName }));
  };

  const handleAddToCart = () => {
    if (addons.length > 0) {
      setPickerOpen(true);
      return;
    }
    cart.addItem({ id: product.id, name: nameWithSize(product.name, product.strength, storeType), price, quantity: 1 });
    toast.success(t("card.added", { name: displayName }));
  };

  return (
    <>
    <article className={cn("flex h-full flex-col", CARD_SURFACE, className)}>
      <CategoryTile category={product.category?.name} image={product.image_url ?? product.image} alt={displayName} productName={product.name} />
      <div className="flex flex-1 flex-col gap-3 p-3 sm:p-4">
        <h3 className="line-clamp-2 text-sm font-medium leading-snug sm:text-base">
          {displayName}
          {product.requires_prescription && (
            <span className="ml-2 rounded border border-destructive/40 px-1 text-[10px] font-semibold text-destructive">Rx</span>
          )}
        </h3>
        <div className="mt-auto flex items-end justify-between gap-2">
          <div className="min-w-0">
            <p className={cn("text-base sm:text-lg", onRequest ? "text-sm" : PRICE_FONT)}>
              {onRequest ? t("card.priceOnRequest") : money(price, currency)}
            </p>
            {!onRequest && hint.kind !== "unknown" && (
              <p className={cn("text-xs", HINT_STYLE[hint.kind])}>{hintLabel(hint)}</p>
            )}
          </div>
          {onRequest ? (
            (askLink || callLink) && (
              <a
                href={askLink ?? callLink ?? undefined}
                {...(askLink ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                aria-label={t(askLink ? "card.ask.aria" : "card.call.aria", { name: displayName })}
                className={cn("inline-flex min-h-11 items-center rounded-[var(--sf-button-radius)] border border-current px-4 text-sm font-medium", FOCUS_RING)}
              >
                {t(askLink ? "card.ask" : "card.call")}
              </a>
            )
          ) : (
            <button
              type="button"
              aria-label={t("card.add.aria", { name: displayName })}
              disabled={hint.kind === "out"}
              onClick={handleAddToCart}
              className={ADD_BUTTON}
            >
              <Plus className="h-5 w-5" />
            </button>
          )}
        </div>
      </div>
    </article>
    {addons.length > 0 ? (
      <AddonPickerDialog
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        productId={product.id}
        displayName={displayName}
        unitPrice={price}
        addons={addons}
        currency={currency}
        onConfirm={handleConfirmAddons}
      />
    ) : null}
    </>
  );
}

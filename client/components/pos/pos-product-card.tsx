"use client";

import { memo } from "react";
import { Sparkles, Clock, Star } from "lucide-react";
import { AvailabilityToggle } from "./pos-availability-toggle";
import { formatCurrency } from "@/lib/utils";
import type { POSProduct } from "@/lib/types/product";
import { useUppercaseDisplayClass } from "@/lib/hooks/use-uppercase-display";
import { useStockVisibility } from "@/lib/hooks/use-stock-visibility";
import { stockLevel } from "@/lib/utils/stock-status";
import { useStore } from "@/lib/context/store-context";
import { isSaleWithoutStockEnabled } from "@/lib/hooks/use-feature-gate";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
  TooltipProvider,
} from "@/components/ui/tooltip";
import { ProductImage } from "@/components/products/product-image";

type PosGroup = "suggestion" | "recent" | "common" | "standard";
export type GroupedProduct = POSProduct & { posGroup: PosGroup };

export const POSProductCard = memo(function POSProductCard({
  product,
  currencyCode,
  addToCart,
  cartQuantity = 0,
  displayStockLevels = true,
}: {
  product: GroupedProduct;
  currencyCode?: string;
  addToCart: (product: POSProduct) => void;
  cartQuantity?: number;
  displayStockLevels?: boolean;
}) {
  let indicator = null;
  let cardStyle =
    "border-border/60 hover:border-primary/40 bg-card hover:bg-muted/30";

  if (product.posGroup === "suggestion") {
    indicator = (
      <div className="absolute top-2 left-2 z-10 flex items-center justify-center gap-1 text-[9px] font-bold text-amber-700 bg-amber-50/90 backdrop-blur-md border border-amber-200/50 px-1.5 py-0.5 rounded-full shadow-sm">
        <Sparkles className="h-2.5 w-2.5" />
        <span>Suggested</span>
      </div>
    );
    cardStyle = "border-amber-200/50 bg-amber-50/30 hover:bg-amber-50/80";
  } else if (product.posGroup === "recent") {
    indicator = (
      <div className="absolute top-2 left-2 z-10 flex items-center justify-center gap-1 text-[9px] font-bold text-blue-700 bg-blue-50/90 backdrop-blur-md border border-blue-200/50 px-1.5 py-0.5 rounded-full shadow-sm">
        <Clock className="h-2.5 w-2.5" />
        <span>Recent</span>
      </div>
    );
    cardStyle = "border-blue-200/50 bg-blue-50/30 hover:bg-blue-50/80";
  } else if (product.posGroup === "common") {
    indicator = (
      <div className="absolute top-2 left-2 z-10 flex items-center justify-center gap-1 text-[9px] font-bold text-yellow-800 bg-yellow-50/90 backdrop-blur-md border border-yellow-200/50 px-1.5 py-0.5 rounded-full shadow-sm">
        <Star className="h-2.5 w-2.5 fill-yellow-600" />
        <span>Popular</span>
      </div>
    );
    cardStyle = "border-yellow-200/50 bg-yellow-50/30 hover:bg-yellow-50/80";
  }

  const { describeStock } = useStockVisibility();
  const { storeProfile, t } = useStore();
  const isUnavailable = product.is_available === false;
  const isUntracked = product.track_stock === false;
  const level = isUntracked ? "ok" : stockLevel(product.stock, product.reorder_level);
  const isOutOfStock = level === "out";
  const isBlocked =
    isUnavailable || (isOutOfStock && !isSaleWithoutStockEnabled(storeProfile?.allow_sale_without_stock));
  const chipLabel = isUnavailable
    ? t("unavailable")
    : isUntracked
      ? t("available")
      : describeStock(product.stock, product.reorder_level);
  const capsClass = useUppercaseDisplayClass();

  const hasRealGeneric =
    Boolean(product.generic_name) &&
    product.generic_name.trim().toLowerCase() !== "generic";
  const hasRealStrength =
    Boolean(product.strength) &&
    product.strength.trim() !== "-";

  const genericAndStrength = [
    hasRealGeneric ? product.generic_name : null,
    hasRealStrength ? product.strength : null,
  ]
    .filter(Boolean)
    .join(" • ");

  const barcodeAndCategory = [product.barcode, product.category_name]
    .filter(Boolean)
    .join(" · ");

  const fallbackId = product.id ? product.id.slice(0, 8) : "";
  const subtitle = genericAndStrength || barcodeAndCategory || fallbackId;

  return (
    <div className="relative w-full h-full">
      <button
        type="button"
        aria-disabled={isBlocked || undefined}
        className={`relative w-full h-full text-left p-2 sm:p-3 border rounded-xl sm:rounded-2xl transition-all duration-200 shadow-[0_1px_3px_rgba(0,0,0,0.02)] flex flex-col justify-between outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:border-ring cursor-pointer ${cardStyle} ${isBlocked ? "opacity-75 grayscale-[0.3]" : ""}`}
        onClick={() => addToCart(product)}
      >
        <div className="w-full">
          {indicator}

          {cartQuantity > 0 && (
            <div className="absolute top-1.5 right-1.5 sm:top-2 sm:right-2 z-10 flex items-center justify-center min-w-[18px] h-[18px] sm:min-w-[22px] sm:h-[22px] px-1 text-[9px] sm:text-[10px] font-bold text-primary-foreground bg-primary shadow-sm rounded-full">
              {cartQuantity}
            </div>
          )}

          <ProductImage
            imageKey={product.image_key}
            categoryName={product.category_name}
            productName={product.name}
            alt=""
            sizePx={56}
            fit="contain"
            zoom="overlay"
            showImage={storeProfile?.pos_show_product_images !== 0}
            className="w-full h-12 sm:h-20 rounded-lg sm:rounded-xl bg-primary/5 text-primary/70 mb-1.5 sm:mb-2.5"
            iconClassName="h-4 w-4 sm:h-5 sm:w-5"
          />

          <TooltipProvider delayDuration={1000}>
            <Tooltip>
              <TooltipTrigger asChild>
                <div
                  title={product.name}
                  className={`text-[11.5px] sm:text-[13px] font-semibold leading-tight mb-0.5 sm:mb-1 line-clamp-2 min-h-[2.2rem] sm:min-h-[2.5rem] flex items-start ${capsClass}`}
                >
                  {product.name}
                </div>
              </TooltipTrigger>
              <TooltipContent side="top">
                <p className="text-xs">{product.name}</p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>

          <div className="text-[10px] sm:text-[11px] text-muted-foreground truncate mb-1 sm:mb-2">
            {subtitle || "\u00A0"}
          </div>
        </div>

        <div className="flex items-center justify-between w-full mt-auto pt-0.5 sm:pt-1">
          <div className="text-[12px] sm:text-[13.5px] font-bold text-primary">
            {formatCurrency(product.unit_price, currencyCode)}
          </div>
          {(displayStockLevels || isUnavailable) && (
            <div
              className={`text-[9px] sm:text-[10px] font-bold px-1.5 sm:px-2 py-0.5 rounded-md ${
                isOutOfStock || isUnavailable
                  ? "bg-destructive/10 text-destructive"
                  : level === "low"
                    ? "bg-amber-500/10 text-amber-600"
                    : "bg-emerald-500/10 text-emerald-600"
              }`}
            >
              {chipLabel}
            </div>
          )}
        </div>
      </button>
      <AvailabilityToggle productId={product.id} productName={product.name} isAvailable={!isUnavailable} isUntracked={isUntracked} />
    </div>
  );
});

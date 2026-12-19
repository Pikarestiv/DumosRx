"use client";

import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/utils";
import { useRevealChangedCartLine } from "@/lib/hooks/use-reveal-changed-cart-line";
import { useStockVisibility } from "@/lib/hooks/use-stock-visibility";
import { isLineAtStockLimit } from "@/lib/pos/scan-pipeline";
import { getCartLineProductId } from "@/lib/hooks/pos-cart-helpers";
import { POSCartItem } from "../pos-cart-item";
import type { CartItem } from "@/lib/hooks/use-pos-cart";
import type { POSProduct } from "@/lib/types/product";

interface ScanModeCartProps {
  cart: CartItem[];
  products: POSProduct[];
  subtotal: number;
  discount: number;
  total: number;
  currencyCode?: string;
  canSellWithoutStock: boolean;
  isLocked: boolean;
  updateQuantity: (id: string, quantity: number) => void;
  removeFromCart: (id: string) => void;
  onCheckout: () => void;
  customerSlot: ReactNode;
}

export function ScanModeCart({
  cart,
  products,
  subtotal,
  discount,
  total,
  currencyCode,
  canSellWithoutStock,
  isLocked,
  updateQuantity,
  removeFromCart,
  onCheckout,
  customerSlot,
}: ScanModeCartProps) {
  const { listRef, revealedId } = useRevealChangedCartLine(cart);
  const { canSeeQuantities } = useStockVisibility();
  const itemCount = cart.reduce(
    (sum, item) => (item.parent_cart_line_id ? sum : sum + item.quantity),
    0,
  );

  return (
    <section
      aria-label="Cart"
      className="flex min-h-0 flex-1 flex-col rounded-t-3xl border-t border-slate-200 bg-white text-foreground dark:border-slate-800 dark:bg-slate-900 lg:max-h-full lg:flex-none lg:self-start lg:rounded-3xl lg:border lg:shadow-sm"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-6 pb-2 lg:px-5">
        <h3 className="font-serif text-lg font-semibold">Cart</h3>
        <span className="text-sm text-muted-foreground lg:ml-auto">
          {itemCount} {itemCount === 1 ? "item" : "items"}
        </span>
        <div className="ml-auto min-w-0 max-w-[60%] lg:ml-0 lg:max-w-none lg:basis-full">
          {customerSlot}
        </div>
      </div>
      <div
        ref={listRef}
        className="min-h-0 flex-1 overflow-y-auto px-4 lg:px-5"
      >
        {cart.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">
            Scan a barcode to add it to the cart.
          </p>
        ) : (
          cart.map((item, index) => {
            const atLimit = isLineAtStockLimit(
              item,
              cart,
              products,
              canSellWithoutStock,
            );
            return (
              <POSCartItem
                key={item.id}
                item={item}
                currencyCode={currencyCode}
                isLast={index === cart.length - 1}
                updateQuantity={updateQuantity}
                removeFromCart={removeFromCart}
                isLocked={isLocked}
                highlighted={revealedId === item.id}
                canIncrease={!atLimit}
              surfaceClassName="bg-white dark:bg-slate-900"
                note={
                  atLimit
                    ? canSeeQuantities
                      ? `Only ${products.find((p) => p.id === getCartLineProductId(item))?.stock ?? item.quantity} in stock`
                      : "No more in stock"
                    : undefined
                }
              />
            );
          })
        )}
      </div>
      <dl className="hidden space-y-2 border-t border-slate-200 px-5 pt-4 text-sm dark:border-slate-800 lg:block">
        <div className="flex justify-between text-muted-foreground">
          <dt>Subtotal</dt>
          <dd>{formatCurrency(subtotal, currencyCode)}</dd>
        </div>
        <div className="flex justify-between text-muted-foreground">
          <dt>Discount</dt>
          <dd>{formatCurrency(discount, currencyCode)}</dd>
        </div>
      </dl>
      <footer className="flex shrink-0 items-center gap-4 border-t border-slate-200 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] dark:border-slate-800 lg:flex-col lg:items-stretch lg:border-t-0 lg:px-5 lg:pb-5">
        <div className="min-w-0 lg:flex lg:items-baseline lg:justify-between">
          <p className="text-xs text-muted-foreground lg:text-sm lg:font-semibold lg:text-foreground">
            Total
          </p>
          <p className="truncate text-xl font-bold lg:text-3xl">
            {formatCurrency(total, currencyCode)}
          </p>
        </div>
        <Button
          size="lg"
          className="h-12 flex-1 rounded-2xl text-base lg:flex-none"
          onClick={onCheckout}
          disabled={cart.length === 0}
        >
          Checkout
          <span className="hidden lg:inline">
            &nbsp;{formatCurrency(total, currencyCode)}
          </span>
        </Button>
      </footer>
    </section>
  );
}

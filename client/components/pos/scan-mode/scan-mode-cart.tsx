"use client";

import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/utils";
import { useRevealChangedCartLine } from "@/lib/hooks/use-reveal-changed-cart-line";
import { isLineAtStockLimit } from "@/lib/pos/scan-pipeline";
import { POSCartItem } from "../pos-cart-item";
import type { CartItem } from "@/lib/hooks/use-pos-cart";
import type { POSProduct } from "@/lib/types/product";

interface ScanModeCartProps {
  cart: CartItem[];
  products: POSProduct[];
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
  const itemCount = cart.reduce((sum, item) => (item.parent_cart_line_id ? sum : sum + item.quantity), 0);

  return (
    <section
      aria-label="Cart"
      className="flex min-h-0 flex-1 flex-col rounded-t-3xl border-t border-slate-200 bg-white text-foreground dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex items-center gap-3 px-4 pt-6 pb-2">
        <h3 className="font-serif text-lg font-semibold">Cart</h3>
        <span className="text-sm text-muted-foreground">
          {itemCount} {itemCount === 1 ? "item" : "items"}
        </span>
        <div className="ml-auto min-w-0 max-w-[60%]">{customerSlot}</div>
      </div>
      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-4">
        {cart.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">Scan a barcode to add it to the cart.</p>
        ) : (
          cart.map((item, index) => (
            <POSCartItem
              key={item.id}
              item={item}
              currencyCode={currencyCode}
              isLast={index === cart.length - 1}
              updateQuantity={updateQuantity}
              removeFromCart={removeFromCart}
              isLocked={isLocked}
              highlighted={revealedId === item.id}
              canIncrease={!isLineAtStockLimit(item, cart, products, canSellWithoutStock)}
            />
          ))
        )}
      </div>
      <footer
        className="flex shrink-0 items-center gap-4 border-t border-slate-200 px-4 pt-3 dark:border-slate-800"
        style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
      >
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">Total</p>
          <p className="truncate text-xl font-bold">{formatCurrency(total, currencyCode)}</p>
        </div>
        <Button size="lg" className="h-12 flex-1 rounded-2xl text-base" onClick={onCheckout} disabled={cart.length === 0}>
          Checkout
        </Button>
      </footer>
    </section>
  );
}

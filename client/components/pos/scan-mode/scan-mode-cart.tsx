"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/utils";
import { useRevealChangedCartLine } from "@/lib/hooks/use-reveal-changed-cart-line";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { POSCartItem } from "../pos-cart-item";
import { POSCartDiscount } from "../pos-cart-discount";
import type { CartItem } from "@/lib/hooks/use-pos-cart";

export interface ScanModeCartDiscount {
  discount: number;
  discountType: "fixed" | "percentage";
  setDiscount: (discount: number) => void;
  setDiscountType: (type: "fixed" | "percentage") => void;
}

interface ScanModeCartProps extends ScanModeCartDiscount {
  cart: CartItem[];
  total: number;
  currencyCode?: string;
  isLocked: boolean;
  updateQuantity: (id: string, quantity: number) => void;
  removeFromCart: (id: string) => void;
  onCheckout: () => void;
  customerSlot: ReactNode;
  lineLimitNote: (item: CartItem) => string | null;
}

export function ScanModeCart({
  cart,
  total,
  currencyCode,
  isLocked,
  updateQuantity,
  removeFromCart,
  onCheckout,
  customerSlot,
  lineLimitNote,
  ...discount
}: ScanModeCartProps) {
  const { listRef, revealedId } = useRevealChangedCartLine(cart);
  const canApplyDiscounts = useHasPermission("apply_discounts");
  const [showDiscount, setShowDiscount] = useState(false);
  const itemCount = cart.reduce((sum, item) => (item.parent_cart_line_id ? sum : sum + item.quantity), 0);

  return (
    <section
      aria-label="Cart"
      className="flex min-h-0 flex-1 flex-col rounded-t-3xl border-t border-slate-200 bg-white text-foreground dark:border-slate-800 dark:bg-slate-900 lg:hidden"
    >
      <div className="flex items-center justify-between px-4 pt-5 pb-2 sm:px-5">
        <h3 className="text-[15px] font-semibold">Current sale</h3>
        <span className="text-xs text-muted-foreground">
          {itemCount} {itemCount === 1 ? "item" : "items"}
        </span>
      </div>
      <div className="px-4 sm:px-0">{customerSlot}</div>
      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-4">
        {cart.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">Scan a barcode to add it to the cart.</p>
        ) : (
          cart.map((item, index) => {
            const note = lineLimitNote(item);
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
                canIncrease={note === null}
                note={note ?? undefined}
                surfaceClassName="bg-white dark:bg-slate-900"
              />
            );
          })
        )}
      </div>
      <div className="space-y-1.5 border-t border-slate-200 px-4 pt-3 dark:border-slate-800">
        <POSCartDiscount
          {...discount}
          showDiscount={showDiscount}
          setShowDiscount={setShowDiscount}
          canApplyDiscounts={canApplyDiscounts}
          currencyCode={currencyCode}
        />
      </div>
      <footer className="flex shrink-0 items-center gap-4 px-4 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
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

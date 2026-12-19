"use client";

import { useState } from "react";
import { motion, useMotionValue, useTransform } from "framer-motion";
import { Minus, Plus, Trash2 } from "lucide-react";
import { cn, formatCurrency } from "@/lib/utils";
import { HintTooltip } from "@/components/ui/hint-tooltip";
import { POSCartItemSourcing } from "./pos-cart-item-sourcing";
import type { CartItem } from "@/lib/hooks/use-pos-cart";
import { useUppercaseDisplayClass } from "@/lib/hooks/use-uppercase-display";
import { useHasPermission } from "@/lib/hooks/use-permissions";

const SWIPE_DELETE_THRESHOLD = -70;
const SWIPE_DELETE_VELOCITY = -500;

interface Props {
  /** Briefly marks the line a cashier just affected, so a quantity change
   * is visible without the list reordering under them. */
  highlighted?: boolean;
  item: CartItem;
  currencyCode?: string;
  isLast: boolean;
  updateQuantity: (id: string, quantity: number) => void;
  removeFromCart: (id: string) => void;
  isLocked?: boolean;
  isResellerSale?: boolean;
  updateUnitPrice?: (id: string, price: number) => void;
  onConfigureSpotSourcing?: (item: CartItem) => void;
  canIncrease?: boolean;
  note?: string;
  surfaceClassName?: string;
}

/** Swipe-left-to-remove cart row: a red delete backdrop revealed as the row is dragged left. */
export function POSCartItem({ item, currencyCode, isLast, updateQuantity, removeFromCart, isLocked = false, isResellerSale = false, updateUnitPrice, onConfigureSpotSourcing, highlighted = false, canIncrease = true, note, surfaceClassName = "bg-background" }: Props) {
  const capsClass = useUppercaseDisplayClass();
  // Unconditional top-level const, never inlined into the JSX branch below -
  // see pos-cart.tsx's canApplyDiscounts for the hook-ordering reason.
  const canOverridePrice = useHasPermission("override_price");
  const [nameExpanded, setNameExpanded] = useState(false);
  const dragX = useMotionValue(0);
  const backdropOpacity = useTransform(dragX, [-1, 0], [1, 0]);

  // The price input is uncontrolled-while-typing:
  // Rationale: docs/CLIENT_COMMENTS.md#line-components-pos-pos-cart-item-tsx-L37
  const [priceInput, setPriceInput] = useState(String(item.unit_price));
  // Re-sync when the external value changes from elsewhere (e.g.
  // Rationale: docs/CLIENT_COMMENTS.md#line-components-pos-pos-cart-item-tsx-L47
  const [syncedUnitPrice, setSyncedUnitPrice] = useState(item.unit_price);
  if (syncedUnitPrice !== item.unit_price) {
    setSyncedUnitPrice(item.unit_price);
    if (Number(priceInput) !== item.unit_price) setPriceInput(String(item.unit_price));
  }

  const commitPrice = () => {
    const val = parseFloat(priceInput);
    if (!Number.isNaN(val)) updateUnitPrice?.(item.id, val);
    else setPriceInput(String(item.unit_price));
  };

  // Same uncontrolled-while-typing pattern as priceInput above:
  // Rationale: docs/CLIENT_COMMENTS.md#line-components-pos-pos-cart-item-tsx-L62
  const [qtyInput, setQtyInput] = useState(String(item.quantity));
  const [syncedQuantity, setSyncedQuantity] = useState(item.quantity);
  if (syncedQuantity !== item.quantity) {
    setSyncedQuantity(item.quantity);
    if (Number(qtyInput) !== item.quantity) setQtyInput(String(item.quantity));
  }

  const commitQuantity = () => {
    const val = parseInt(qtyInput, 10);
    if (!Number.isNaN(val) && val !== item.quantity) updateQuantity(item.id, val);
    else setQtyInput(String(item.quantity));
  };

  const isChildAddon = Boolean(item.parent_cart_line_id);
  const qtyStep = isChildAddon
    ? Math.max(1, Math.round(item.quantity / Math.max(1, item.per_unit_qty ?? 1)))
    : 1;

  return (
    <div
      data-cart-item-id={item.id}
      data-parent-cart-line-id={item.parent_cart_line_id || undefined}
      className={cn(
        "relative overflow-hidden rounded-lg transition-colors duration-500 motion-reduce:transition-none",
        isChildAddon && "pl-5 ml-2 border-l-2 border-primary/30",
        highlighted && "bg-primary/10",
      )}
    >
      {!isLocked && (
        <motion.div
          aria-hidden="true"
          data-swipe-delete-backdrop
          style={{ opacity: backdropOpacity }}
          className="absolute inset-0 flex items-center justify-end pr-4 bg-destructive text-destructive-foreground"
        >
          <Trash2 className="w-4 h-4" />
        </motion.div>
      )}
      <motion.div
        style={{ x: dragX }}
        drag={isLocked ? false : "x"}
        dragConstraints={{ left: -100, right: 0 }}
        dragElastic={{ left: 0.5, right: 0 }}
        dragSnapToOrigin
        onDragEnd={(_, info) => {
          if (isLocked) return;
          if (info.offset.x < SWIPE_DELETE_THRESHOLD || info.velocity.x < SWIPE_DELETE_VELOCITY) {
            removeFromCart(item.id);
          }
        }}
        className={cn(
          "relative flex flex-wrap items-center gap-x-3 gap-y-1 py-2 touch-pan-y group",
          highlighted ? "bg-transparent" : surfaceClassName,
          !isLast && "border-b border-border",
        )}
      >
        <div className="flex-1 min-w-0">
          <div className="flex items-start gap-1.5 mb-0.5">
            <HintTooltip text={item.name}>
              <button
                type="button"
                aria-expanded={nameExpanded}
                onClick={() => setNameExpanded((expanded) => !expanded)}
                className={cn(
                  "min-w-0 text-left text-[12.5px] font-semibold break-words leading-tight rounded cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  !nameExpanded && "line-clamp-2",
                  capsClass,
                )}
              >
                {item.name}
              </button>
            </HintTooltip>
            {item.item_type === "service" && (
              <span className="inline-flex items-center text-[9.5px] font-medium px-1 py-0.2 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 shrink-0">
                Service
              </span>
            )}
            {isChildAddon && (
              <span className="inline-flex items-center text-[9.5px] font-medium px-1.5 py-0.2 rounded bg-primary/10 text-primary border border-primary/20 shrink-0">
                Add-on{item.per_unit_qty ? ` · ${item.per_unit_qty}/item` : ""}
              </span>
            )}
          </div>
          {isResellerSale && canOverridePrice ? (
            <div className="flex flex-col items-start gap-1 text-[11.5px]">
              <input
                type="number"
                aria-label="Override unit price"
                inputMode="decimal"
                min={0}
                step="any"
                value={priceInput}
                onChange={(e) => setPriceInput(e.target.value)}
                onBlur={commitPrice}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.currentTarget.blur();
                  }
                }}
                className="w-20 h-6 px-1.5 rounded border border-border bg-background text-[11.5px]"
              />
              <span className="text-muted-foreground">each (list {formatCurrency(item.original_unit_price, currencyCode)})</span>
            </div>
          ) : (
            <div className="text-[11.5px] text-muted-foreground leading-tight">
              {formatCurrency(item.unit_price, currencyCode)} each
            </div>
          )}
          {note && <div className="text-[11.5px] font-medium text-amber-700 dark:text-amber-400">{note}</div>}
        </div>
        {isLocked && (
          <span className="text-xs font-semibold text-muted-foreground px-2">
            Qty: {item.quantity}
          </span>
        )}
        {!isLocked && (
          <div className="flex items-center border border-border rounded-lg overflow-hidden shrink-0 bg-muted/30">
            <button
              type="button"
              aria-label="Decrease quantity"
              className="w-6 h-6 flex items-center justify-center text-muted-foreground hover:bg-muted transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => updateQuantity(item.id, item.quantity - qtyStep)}
            >
              <Minus className="w-3 h-3" strokeWidth={2.5} />
            </button>
            <input
              type="number"
              inputMode="numeric"
              min={qtyStep}
              step={qtyStep}
              value={qtyInput}
              onChange={(e) => setQtyInput(e.target.value)}
              onFocus={(e) => e.currentTarget.select()}
              onBlur={commitQuantity}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.currentTarget.blur();
                }
              }}
              className="w-9 text-center text-xs font-semibold bg-transparent border-0 outline-none focus:ring-1 focus:ring-primary rounded [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
            />
            <button
              type="button"
              aria-label="Increase quantity"
              disabled={!canIncrease}
              className="w-6 h-6 flex items-center justify-center text-muted-foreground hover:bg-muted transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
              onClick={() => updateQuantity(item.id, item.quantity + qtyStep)}
            >
              <Plus className="w-3 h-3" strokeWidth={2.5} />
            </button>
          </div>
        )}
        <div className="text-[13px] font-bold min-w-[56px] text-right">
          {formatCurrency(item.subtotal, currencyCode)}
        </div>
        {!isLocked && (
          <button
            type="button"
            aria-label={`Remove ${item.name} from cart`}
            className="text-muted-foreground hover:text-destructive cursor-pointer shrink-0 ml-1 rounded p-1 outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => removeFromCart(item.id)}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
        <div className="basis-full empty:hidden">
          <POSCartItemSourcing
            item={item}
            currencyCode={currencyCode}
            isLocked={isLocked}
            onConfigureSpotSourcing={onConfigureSpotSourcing}
          />
        </div>
      </motion.div>
    </div>
  );
}

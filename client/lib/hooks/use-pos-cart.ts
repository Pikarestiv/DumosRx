"use client";

import { useMemo, useEffect, useCallback } from "react";
import { toast } from "sonner";
import { useStore } from "@/lib/context/store-context";
import { useFeatureGate } from "@/lib/hooks/use-feature-gate";
import { useDisplayName } from "@/lib/hooks/use-uppercase-display";
import { useStockVisibility } from "@/lib/hooks/use-stock-visibility";
import { formatBackorderWarning, formatInsufficientStock } from "@/lib/utils/stock-status";
import {
  calculateSubtotal,
  calculateTax,
  calculateDiscountAmount,
  calculateTotal,
  roundMoney,
} from "@/lib/utils/pos-calculations";
import type { POSProduct as Product } from "@/lib/types/product";
export type { POSProduct as Product } from "@/lib/types/product";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import {
  usePOSCartStore, clearPOSCartContents, restorePOSCart, repriceCartFromCatalog,
  buildNewCartItem, buildNewServiceCartItem, applySpotSourcingConfig, updateCartSpotSourcing,
  type CartItem, type MarkupType, type AddToCartOptions, type SpotSourcingConfig, type SpotSourcingSplitOptions,
} from "./use-pos-cart-store";
import {
  applyCartQuantityUpdate, buildConfiguredCartLines, buildQuantityOverrides,
  findMatchingCartParent, getCartLineProductId, sumTrackedDemandByProduct, validateDemandIncrease,
} from "./pos-cart-helpers";
import type { Service } from "@/lib/types/service";
export {
  clearPOSCartStorage, repriceCartFromCatalog,
  type CartItem, type CartRepricing, type MarkupType, type RedeemedOption,
  type SelectedAddonInput, type AddToCartOptions, type SpotSourcingConfig, type SpotSourcingSplitOptions,
} from "./use-pos-cart-store";

export function usePOSCart(products: Product[]) {
  const { vatPercentage, t } = useStore();
  const { canUseLoyaltyProgram, canSellWithoutStock } = useFeatureGate();
  const { canSeeQuantities } = useStockVisibility();
  const cart = usePOSCartStore((state) => state.cart);
  const setCart = usePOSCartStore((state) => state.setCart);
  const discount = usePOSCartStore((state) => state.discount);
  const setStoreDiscount = usePOSCartStore((state) => state.setDiscount);
  const discountType = usePOSCartStore((state) => state.discountType);
  const setStoreDiscountType = usePOSCartStore((state) => state.setDiscountType);
  const redeemedOption = usePOSCartStore((state) => state.redeemedOption);
  const setRedeemedOption = usePOSCartStore((state) => state.setRedeemedOption);
  const isResellerSale = usePOSCartStore((state) => state.isResellerSale);
  const setStoreIsResellerSale = usePOSCartStore((state) => state.setIsResellerSale);
  const markupType = usePOSCartStore((state) => state.markupType);
  const setMarkupType = usePOSCartStore((state) => state.setMarkupType);
  const isHydrated = useHydrated();

  const setDiscount = useCallback((value: number) => {
    setStoreDiscount(value);
    setRedeemedOption(null);
  }, [setStoreDiscount, setRedeemedOption]);

  const setDiscountType = useCallback((type: "fixed" | "percentage") => {
    setStoreDiscountType(type);
    setRedeemedOption(null);
  }, [setStoreDiscountType, setRedeemedOption]);

  const redeemReward = useCallback(
    (option: { id: string; label: string; points_cost: number; discount_value: number }) => {
      setStoreDiscount(option.discount_value);
      setStoreDiscountType("fixed");
      setRedeemedOption({
        id: option.id,
        label: option.label,
        pointsCost: option.points_cost,
        discountValue: option.discount_value,
      });
    },
    [setStoreDiscount, setStoreDiscountType, setRedeemedOption],
  );

  const clearRedemption = useCallback(() => {
    setStoreDiscount(0);
    setRedeemedOption(null);
  }, [setStoreDiscount, setRedeemedOption]);

  useEffect(() => {
    if (products.length === 0) return;
    const { cart: repriced, repricedNames } = repriceCartFromCatalog(cart, products);
    if (repriced === cart) return;
    setCart(repriced);
    if (repricedNames.length > 0) {
      toast.warning(
        `Price updated from the catalog: ${repricedNames.join(", ")}`,
      );
    }
  }, [products, cart, setCart]);

  useEffect(() => {
    if (!canUseLoyaltyProgram && redeemedOption) clearRedemption();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canUseLoyaltyProgram, redeemedOption]);

  const subtotal = useMemo(() => calculateSubtotal(cart), [cart]);
  const calculatedDiscount = useMemo(() => calculateDiscountAmount(subtotal, discount, discountType), [subtotal, discount, discountType]);
  const tax = useMemo(() => calculateTax(Math.max(0, subtotal - calculatedDiscount), vatPercentage), [subtotal, calculatedDiscount, vatPercentage]);
  const total = useMemo(() => calculateTotal(subtotal, tax, calculatedDiscount), [subtotal, tax, calculatedDiscount]);

  const displayName = useDisplayName();
  const refuseUnavailable = useCallback(
    (name: string) => toast.error(t("unavailable_toast").replace("{name}", displayName(name))),
    [t, displayName],
  );

  const removeFromCart = useCallback(
    (id: string) => {
      const removed = cart.find((item) => item.id === id);
      if (!removed) return;
      const children = cart.filter((item) => item.parent_cart_line_id === id);
      const removedBatch = [removed, ...children];
      const removedIds = new Set(removedBatch.map((item) => item.id));
      setCart((prev) => prev.filter((item) => !removedIds.has(item.id)));
      toast(`${displayName(removed.name)} removed from cart`, {
        action: {
          label: "Undo",
          onClick: () =>
            setCart((prev) => [
              ...prev,
              ...removedBatch.filter((entry) => !prev.some((existing) => existing.id === entry.id)),
            ]),
        },
      });
    },
    [cart, setCart, displayName],
  );

  const updateQuantity = useCallback(
    (id: string, newQuantity: number) => {
      if (newQuantity <= 0) {
        removeFromCart(id);
        return;
      }

      const currentItem = cart.find((item) => item.id === id);
      if (!currentItem) return;
      if (currentItem.item_type === "service") {
        setCart((prev) => applyCartQuantityUpdate(prev, id, newQuantity));
        return;
      }

      const productMap = new Map(products.map((m) => [m.id, m]));
      if (newQuantity > currentItem.quantity && !currentItem.is_spot_sourced) {
        const validation = validateDemandIncrease(
          sumTrackedDemandByProduct(cart),
          sumTrackedDemandByProduct(cart, buildQuantityOverrides(cart, id, newQuantity)),
          (pid) => productMap.get(pid),
          canSellWithoutStock,
        );
        if (validation.blocked) {
          if (validation.unavailableName) refuseUnavailable(validation.unavailableName);
          else if (validation.insufficientStock !== undefined) {
            toast.warning(formatInsufficientStock(validation.insufficientStock, canSeeQuantities));
          }
          return;
        }
        for (const warn of validation.backorderWarnings) {
          toast.warning(formatBackorderWarning(warn.stock, warn.projected, canSeeQuantities));
        }
      }

      const parentLine = currentItem.parent_cart_line_id
        ? cart.find((item) => item.id === currentItem.parent_cart_line_id)
        : undefined;
      if (parentLine && parentLine.quantity > 0) {
        const perUnit = Math.max(1, Math.round(newQuantity / parentLine.quantity));
        const snappedQty = perUnit * parentLine.quantity;
        if (snappedQty > currentItem.quantity && !currentItem.is_spot_sourced) {
          const validation = validateDemandIncrease(
            sumTrackedDemandByProduct(cart),
            sumTrackedDemandByProduct(cart, new Map([[id, snappedQty]])),
            (pid) => productMap.get(pid),
            canSellWithoutStock,
          );
          if (validation.blocked) {
            if (validation.unavailableName) refuseUnavailable(validation.unavailableName);
            else if (validation.insufficientStock !== undefined) {
              toast.warning(formatInsufficientStock(validation.insufficientStock, canSeeQuantities));
            }
            return;
          }
        }
      }
      setCart((prev) => applyCartQuantityUpdate(prev, id, newQuantity, parentLine));
    },
    [products, cart, setCart, removeFromCart, canSeeQuantities, canSellWithoutStock, refuseUnavailable],
  );

  const addToCart = useCallback(
    (product: Product, options?: AddToCartOptions): boolean => {
      if (product.is_addon) {
        toast.error("Add-on items cannot be sold on their own. Select a main menu item first.");
        return false;
      }
      if (product.is_available === false) {
        refuseUnavailable(product.name);
        return false;
      }

      const addons = options?.addons ?? [];
      for (const addon of addons) {
        if (addon.product.is_available === false) {
          refuseUnavailable(addon.product.name);
          return false;
        }
      }

      if (
        options?.isSpotSourced &&
        !options.forceNewInstance &&
        options.quantity === undefined &&
        options.sellingPrice === undefined &&
        addons.length === 0
      ) {
        const existingSpot = cart.find(
          (item) =>
            !item.parent_cart_line_id &&
            item.is_spot_sourced &&
            getCartLineProductId(item) === product.id,
        );
        if (existingSpot) {
          updateQuantity(existingSpot.id, existingSpot.quantity + 1);
          return true;
        }
      }

      const existingItem =
        !options?.forceNewInstance && !options?.isSpotSourced
          ? findMatchingCartParent(cart, product.id, addons)
          : undefined;

      if (existingItem) {
        if (options?.isSpotSourced) {
          setCart((prev) =>
            prev.map((item) =>
              item.id === existingItem.id
                ? applySpotSourcingConfig(item, {
                    isSpotSourced: true,
                    sourcingCost: options.sourcingCost,
                    paymentSource: options.paymentSource,
                    partner: options.partner,
                    quantity: options.quantity ?? item.quantity + 1,
                    sellingPrice: options.sellingPrice,
                  })
                : item,
            ),
          );
          toast.success(`${displayName(product.name)} added as spot-sourced`);
          return true;
        }
        updateQuantity(existingItem.id, existingItem.quantity + (options?.quantity ?? 1));
        return true;
      }

      const untracked = product.track_stock === false;
      const newLines = buildConfiguredCartLines(product, options, buildNewCartItem);

      if (!options?.isSpotSourced) {
        const currentDemand = sumTrackedDemandByProduct(cart);
        const projectedDemand = sumTrackedDemandByProduct([...cart, ...newLines]);
        const involvedProducts = new Map<string, Product>([[product.id, product]]);
        for (const addon of addons) involvedProducts.set(addon.product.id, addon.product);
        const validation = validateDemandIncrease(
          currentDemand,
          projectedDemand,
          (pid) => products.find((p) => p.id === pid) ?? involvedProducts.get(pid),
          canSellWithoutStock,
          product.id,
        );
        if (validation.blocked) {
          if (validation.outOfStock) toast.error("This item is out of stock");
          else if (validation.insufficientStock !== undefined) {
            toast.warning(formatInsufficientStock(validation.insufficientStock, canSeeQuantities));
          }
          return false;
        }
        for (const warn of validation.backorderWarnings) {
          toast.warning(formatBackorderWarning(warn.stock, warn.projected, canSeeQuantities));
        }
      }

      setCart((prev) => [...prev, ...newLines]);
      if (options?.isSpotSourced) {
        toast.success(`${displayName(product.name)} added as spot-sourced`);
      } else if (product.stock > 0 || untracked) {
        toast.success(`${displayName(product.name)} added to cart`);
      }
      return true;
    },
    [products, cart, setCart, updateQuantity, displayName, canSeeQuantities, canSellWithoutStock, refuseUnavailable],
  );

  const updateSpotSourcing = useCallback(
    (id: string, config: SpotSourcingConfig | null, splitOptions?: SpotSourcingSplitOptions) => {
      const currentItem = cart.find((item) => item.id === id);
      const baseProductId = currentItem ? getCartLineProductId(currentItem) : id;
      const product = products.find((p) => p.id === baseProductId);
      const availableStock = product?.stock ?? currentItem?.stock ?? 0;
      const result = updateCartSpotSourcing(
        cart, id, config, availableStock, canSellWithoutStock || product?.track_stock === false, isResellerSale, splitOptions,
      );
      setCart(result.cart);
      if (result.removedName) {
        toast.info(`${displayName(result.removedName)} removed from cart (no shelf stock available)`);
      }
    },
    [products, cart, setCart, canSellWithoutStock, isResellerSale, displayName],
  );

  const addServiceToCart = useCallback(
    (service: Service, quantity = 1) => {
      const existing = cart.find((item) => item.id === service.id && item.item_type === "service");
      if (existing) {
        updateQuantity(service.id, existing.quantity + quantity);
      } else {
        const cartItem = buildNewServiceCartItem(service, quantity);
        setCart((prev) => [...prev, cartItem]);
        toast.success(`${displayName(service.name)} added to cart`);
      }
    },
    [cart, updateQuantity, setCart, displayName],
  );

  const updateUnitPrice = useCallback(
    (id: string, newPrice: number) => {
      setCart((prev) =>
        prev.map((item) => {
          if (item.id !== id) return item;
          const clamped = Math.max(newPrice, 0);
          return { ...item, unit_price: clamped, subtotal: roundMoney(clamped * item.quantity) };
        }),
      );
    },
    [setCart],
  );

  const setIsResellerSale = useCallback(
    (value: boolean) => {
      setStoreIsResellerSale(value);
      if (!value) {
        setCart((prev) =>
          prev.map((item) => {
            const restoredPrice = item.price_override ?? item.original_unit_price;
            return {
              ...item,
              unit_price: restoredPrice,
              subtotal: roundMoney(restoredPrice * item.quantity),
            };
          }),
        );
        setMarkupType(null);
      }
    },
    [setStoreIsResellerSale, setCart, setMarkupType],
  );

  const clearCart = useCallback(() => {
    clearPOSCartContents();
  }, []);

  const restoreCart = useCallback(
    (
      items: CartItem[],
      restoredDiscount?: number,
      restoredDiscountType?: "fixed" | "percentage",
      restoredMarkup?: { isResellerSale: boolean; markupType: MarkupType | null },
    ) => {
      restorePOSCart(items, restoredDiscount, restoredDiscountType, restoredMarkup);
    },
    [],
  );

  return {
    cart: isHydrated ? cart : [],
    addToCart,
    addServiceToCart,
    updateQuantity,
    removeFromCart,
    clearCart,
    restoreCart,
    subtotal: isHydrated ? subtotal : 0,
    tax: isHydrated ? tax : 0,
    total: isHydrated ? total : 0,
    discount: isHydrated ? discount : 0,
    discountType: isHydrated ? discountType : "fixed",
    calculatedDiscount: isHydrated ? calculatedDiscount : 0,
    setDiscount,
    setDiscountType,
    redeemedOption: isHydrated ? redeemedOption : null,
    redeemReward,
    clearRedemption,
    updateUnitPrice,
    updateSpotSourcing,
    isResellerSale: isHydrated ? isResellerSale : false,
    setIsResellerSale,
    markupType: isHydrated ? markupType : null,
    setMarkupType,
  };
}

"use client";

import { useEffect, useCallback } from "react";
import { roundMoney } from "@/lib/utils/pos-calculations";
import { usePOSCartStore } from "./use-pos-cart-store";

export function usePOSCartDiscount(canUseLoyaltyProgram: boolean) {
  const discount = usePOSCartStore((state) => state.discount);
  const setStoreDiscount = usePOSCartStore((state) => state.setDiscount);
  const discountType = usePOSCartStore((state) => state.discountType);
  const setStoreDiscountType = usePOSCartStore((state) => state.setDiscountType);
  const redeemedOption = usePOSCartStore((state) => state.redeemedOption);
  const setRedeemedOption = usePOSCartStore((state) => state.setRedeemedOption);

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
    if (!canUseLoyaltyProgram && redeemedOption) clearRedemption();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canUseLoyaltyProgram, redeemedOption]);

  return { discount, setDiscount, discountType, setDiscountType, redeemedOption, redeemReward, clearRedemption };
}

export function usePOSCartReseller() {
  const setCart = usePOSCartStore((state) => state.setCart);
  const isResellerSale = usePOSCartStore((state) => state.isResellerSale);
  const setStoreIsResellerSale = usePOSCartStore((state) => state.setIsResellerSale);
  const markupType = usePOSCartStore((state) => state.markupType);
  const setMarkupType = usePOSCartStore((state) => state.setMarkupType);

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

  return { isResellerSale, setIsResellerSale, markupType, setMarkupType, updateUnitPrice };
}

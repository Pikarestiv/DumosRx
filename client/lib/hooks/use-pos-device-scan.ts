import { useCallback } from "react";
import { toast } from "sonner";
import { findUnitsByIdentifier } from "@/lib/db/queries/inventory-units-state";
import { getActiveStoreId } from "@/lib/db/core";
import { deviceBlockReason, deviceIdentifier } from "@/lib/units/device-labels";
import { describeOnlineHold, onlineHoldFor } from "@/lib/online-orders/reservations";
import type { AddToCartOptions, CartItem, Product } from "@/lib/hooks/use-pos-cart";

interface Params {
  products: Product[];
  cart: CartItem[];
  addToCart: (product: Product, options?: AddToCartOptions) => boolean | void;
}

// A scan that matched no barcode may be a device's IMEI or serial (device-tracking design 6.3 step 2).
export function usePOSDeviceScan({ products, cart, addToCart }: Params) {
  return useCallback(async (code: string): Promise<boolean> => {
    const storeId = getActiveStoreId();
    const matches = await findUnitsByIdentifier(code);
    const here = matches.filter((u) => !storeId || u.store_id === storeId);
    const unit = here.find((u) => u.live) ?? here[0];
    if (!unit) {
      if (matches.some((u) => u.live)) {
        toast.info(`${deviceIdentifier(matches[0])} is in stock at another branch.`);
        return true;
      }
      return false;
    }
    if (cart.some((line) => line.unit_picks?.some((p) => p.id === unit.id))) {
      toast.info(`${deviceIdentifier(unit)} is already in the cart.`);
      return true;
    }
    const hold = onlineHoldFor(unit.id);
    const blocked = hold ? describeOnlineHold(hold) : deviceBlockReason(unit, "scan");
    const product = products.find((p) => p.id === unit.product_id);
    if (blocked || !product) {
      toast.error(`${deviceIdentifier(unit)}: ${blocked ?? "this product isn't on sale here"}.`);
      return true;
    }
    addToCart(product, { forceNewInstance: true, quantity: 1, unitPicks: [{ id: unit.id, pickedBy: "scan", label: deviceIdentifier(unit) }] });
    return true;
  }, [products, cart, addToCart]);
}

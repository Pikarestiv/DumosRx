import { PhantomSaleBanner } from "./phantom-sale-banner";
import { DevicePickerDialog } from "./device-picker-dialog";
import type { AddToCartOptions, CartItem, Product } from "@/lib/hooks/use-pos-cart";

export function PosDevicePanels(props: { cart: CartItem[]; addToCart: (product: Product, options?: AddToCartOptions) => boolean | void }) {
  return (
    <>
      <PhantomSaleBanner />
      <DevicePickerDialog {...props} />
    </>
  );
}

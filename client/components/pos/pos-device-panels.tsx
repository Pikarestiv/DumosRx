import { PhantomSaleBanner } from "./phantom-sale-banner";
import { DevicePickerDialog } from "./device-picker-dialog";
import { PendingDeviceStrip } from "./pending-device-strip";
export { guardPendingDevices } from "@/lib/store/use-pending-devices";
import type { AddToCartOptions, CartItem, Product } from "@/lib/hooks/use-pos-cart";

export function PosDevicePanels(props: {
  cart: CartItem[];
  addToCart: (product: Product, options?: AddToCartOptions) => boolean | void;
  removeFromCart: (lineId: string) => void;
}) {
  return (
    <>
      <PhantomSaleBanner />
      <PendingDeviceStrip cart={props.cart} removeFromCart={props.removeFromCart} />
      <DevicePickerDialog cart={props.cart} addToCart={props.addToCart} />
    </>
  );
}

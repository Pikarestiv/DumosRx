import { useState } from "react";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { usePOSCart, type Product } from "@/lib/hooks/use-pos-cart";
import { usePOSAddToCart } from "@/lib/hooks/use-pos-add-to-cart";
import { POSScanMode, type POSScanModeProps } from "@/components/pos/scan-mode/pos-scan-mode";

export const defaultProducts: Product[] = [
  { id: "p1", name: "Emzor Paracetamol", generic_name: "", strength: "", unit_price: 350, stock: 2, barcode: "111" },
  { id: "p2", name: "Vitamin C", generic_name: "", strength: "", unit_price: 1500, stock: 10, barcode: "222" },
];

type HarnessProps = Partial<
  Pick<POSScanModeProps, "onClose" | "onCheckout" | "paused" | "canManageProducts" | "onSearchProducts" | "onNewProduct">
> & {
  products?: Product[];
};

function HarnessBody({ products = defaultProducts, ...overrides }: HarnessProps) {
  const cart = usePOSCart(products);
  const { handleAddToCart } = usePOSAddToCart({
    cart: cart.cart,
    addToCart: cart.addToCart,
    isPrescriptionLocked: false,
    canSellWithoutStock: false,
    setSearchTerm: () => {},
  });
  return (
    <POSScanMode
      onClose={() => {}}
      onCheckout={() => {}}
      paused={false}
      canManageProducts
      onSearchProducts={() => {}}
      onNewProduct={() => {}}
      {...overrides}
      storeName="Pikalocal Store"
      products={products}
      cart={cart.cart}
      discount={cart.discount}
      discountType={cart.discountType}
      setDiscount={cart.setDiscount}
      setDiscountType={cart.setDiscountType}
      total={cart.total}
      canSellWithoutStock={false}
      isLocked={false}
      handleAddToCart={handleAddToCart}
      updateQuantity={cart.updateQuantity}
      removeFromCart={cart.removeFromCart}
      customerSlot={<button type="button">Walk-in customer</button>}
    />
  );
}

export function ScanModeHarness(props: HarnessProps) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } }));
  return (
    <QueryClientProvider client={client}>
      <HarnessBody {...props} />
    </QueryClientProvider>
  );
}

export function scan(code: string) {
  const feed = screen.getByLabelText("camera feed");
  fireEvent.change(feed, { target: { value: code } });
  fireEvent.change(feed, { target: { value: "" } });
}

export function cartLine(id: string) {
  return document.querySelector(`[data-cart-item-id="${id}"]`) as HTMLElement;
}

export function increaseButton(id: string) {
  return within(cartLine(id)).getByRole("button", { name: "Increase quantity" }) as HTMLButtonElement;
}

export function advance(ms: number) {
  void act(() => {
    vi.advanceTimersByTime(ms);
  });
}

export const statusText = () => (screen.getByRole("status").textContent ?? "").toLowerCase();

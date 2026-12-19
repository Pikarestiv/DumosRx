import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }),
}));
vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ vatPercentage: 0, t: (key: string) => key, storeProfile: { name: "Pikalocal Store" } }),
}));
vi.mock("@/lib/hooks/use-feature-gate", () => ({
  useFeatureGate: () => ({ canUseLoyaltyProgram: false, canSellWithoutStock: false }),
}));
vi.mock("@/lib/hooks/use-stock-visibility", () => ({
  useStockVisibility: () => ({ canSeeQuantities: true }),
}));
vi.mock("@/lib/hooks/use-permissions", () => ({ useHasPermission: () => true }));

// The camera is hardware: the stand-in lets a test "hold" a code in front of it.
vi.mock("@/components/scanner/barcode-camera", () => ({
  BarcodeCamera: ({ onScan, children }: { onScan: (code: string) => void; children?: React.ReactNode }) => (
    <div>
      <input aria-label="camera feed" onChange={(e) => onScan(e.target.value)} />
      {children}
    </div>
  ),
}));

import { usePOSCart, clearPOSCartStorage, type Product } from "@/lib/hooks/use-pos-cart";
import { usePOSAddToCart } from "@/lib/hooks/use-pos-add-to-cart";
import { POSScanMode } from "@/components/pos/scan-mode/pos-scan-mode";
import { SCAN_TOAST_MS } from "@/lib/hooks/use-pos-scan-mode";

const products: Product[] = [
  { id: "p1", name: "Emzor Paracetamol", generic_name: "", strength: "", unit_price: 350, stock: 2, barcode: "111" },
  { id: "p2", name: "Vitamin C", generic_name: "", strength: "", unit_price: 1500, stock: 10, barcode: "222" },
];

function Harness({ onClose = () => {} }: { onClose?: () => void }) {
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
      onClose={onClose}
      onCheckout={() => {}}
      storeName="Pikalocal Store"
      products={products}
      cart={cart.cart}
      total={cart.total}
      canSellWithoutStock={false}
      isLocked={false}
      paused={false}
      handleAddToCart={handleAddToCart}
      updateQuantity={cart.updateQuantity}
      removeFromCart={cart.removeFromCart}
      onMultipleMatches={() => {}}
      customerSlot={<button type="button">Walk-in customer</button>}
    />
  );
}

function scan(code: string) {
  const feed = screen.getByLabelText("camera feed");
  fireEvent.change(feed, { target: { value: code } });
  fireEvent.change(feed, { target: { value: "" } });
}

function cartLine(id: string) {
  return document.querySelector(`[data-cart-item-id="${id}"]`) as HTMLElement;
}

function increaseButton(id: string) {
  return within(cartLine(id)).getByRole("button", { name: "Increase quantity" }) as HTMLButtonElement;
}

function advance(ms: number) {
  void act(() => {
    vi.advanceTimersByTime(ms);
  });
}

const statusText = () => (screen.getByRole("status").textContent ?? "").toLowerCase();

describe("POS scan mode", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    clearPOSCartStorage();
  });
  afterEach(() => vi.useRealTimers());

  it("stays open across scans and replaces the single toast with the latest scan", () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);

    scan("111");
    expect(statusText()).toContain("added emzor paracetamol");
    advance(1000);
    scan("222");

    const status = screen.getByRole("status");
    expect(statusText()).toContain("added vitamin c");
    expect(statusText()).not.toContain("emzor");
    expect(within(status).getAllByRole("button", { name: "Undo" })).toHaveLength(1);
    expect(screen.getByRole("dialog", { name: /scan items/i })).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText("2 items")).toBeTruthy();
  });

  it("adds one unit while a code is held in front of the camera, and another after it leaves", () => {
    render(<Harness />);
    scan("222");
    advance(300);
    scan("222");
    expect(screen.getByText("1 item")).toBeTruthy();

    advance(1000);
    scan("222");
    expect(statusText()).toContain("now 2 in cart");
  });

  it("Undo removes exactly the unit that scan added", () => {
    render(<Harness />);
    scan("222");
    advance(1000);
    scan("222");
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));

    expect(screen.getByText("1 item")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("auto-hides the toast", () => {
    render(<Harness />);
    scan("222");
    advance(SCAN_TOAST_MS);
    expect(statusText()).toBe("");
  });

  it("disables + once a line reaches the available stock and refuses a further scan", () => {
    render(<Harness />);
    scan("111");
    expect(increaseButton("p1").disabled).toBe(false);

    advance(1000);
    scan("111");
    expect(increaseButton("p1").disabled).toBe(true);

    advance(1000);
    scan("111");
    expect(statusText()).toContain("only 2 left");
    expect(screen.getByTestId("scan-frame").getAttribute("data-flash")).toBe("error");
    expect(screen.getByText("2 items")).toBeTruthy();
  });

  it("flags an unknown code without touching the cart", () => {
    render(<Harness />);
    scan("  999 ");
    expect(statusText()).toContain("barcode not in your products");
    expect(statusText()).toContain("999");
    expect(screen.getByText("0 items")).toBeTruthy();
  });

  it("closes with the cart untouched", () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    scan("222");
    fireEvent.click(screen.getByRole("button", { name: "Close scan mode" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.getByText("1 item")).toBeTruthy();
  });
});

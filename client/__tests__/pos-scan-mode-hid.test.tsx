import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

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
vi.mock("@/components/scanner/barcode-camera", () => import("./helpers/barcode-camera-stand-in"));

import { act, render, screen, within } from "@testing-library/react";
import { clearPOSCartStorage } from "@/lib/hooks/use-pos-cart";
import { useHidScannerStore } from "@/lib/hooks/use-hid-scanner-seen";
import { ScanModeHarness as BaseHarness, scan } from "./helpers/scan-mode-harness";
import type { Product } from "@/lib/hooks/use-pos-cart";

const products: Product[] = [
  { id: "p2", name: "Vitamin C", generic_name: "", strength: "", unit_price: 1500, stock: 10, barcode: "6151100012345" },
];
const CODE = "6151100012345";

function ScanModeHarness(props: { paused?: boolean }) {
  return <BaseHarness products={products} {...props} />;
}

const FAST_GAP_MS = 10;

function burst(code: string, target: EventTarget = document.body, terminator = "Enter") {
  let enter: KeyboardEvent | undefined;
  act(() => {
    for (const char of code) {
      target.dispatchEvent(new KeyboardEvent("keydown", { key: char, bubbles: true, cancelable: true }));
      vi.advanceTimersByTime(FAST_GAP_MS);
    }
    enter = new KeyboardEvent("keydown", { key: terminator, bubbles: true, cancelable: true });
    target.dispatchEvent(enter);
    vi.advanceTimersByTime(200);
  });
  return enter as KeyboardEvent;
}

const chip = () => screen.queryAllByText("USB scanner ready");

describe("POS scan mode with a USB or Bluetooth scanner", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    clearPOSCartStorage();
    useHidScannerStore.setState({ seen: false });
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: true,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("adds a scanner burst from anywhere on the screen, and two scans of one code make two units", () => {
    render(<ScanModeHarness />);
    burst(CODE);
    expect(screen.getByText("1 item")).toBeTruthy();
    burst(CODE);
    expect(screen.getByText("2 items")).toBeTruthy();
  });

  it("shows the USB scanner ready chip only after the first scanner burst", () => {
    render(<ScanModeHarness />);
    scan(CODE);
    const form = screen.getByRole("form", { name: "Barcode" });
    expect(form).toBeTruthy();
    expect(chip()).toHaveLength(0);

    burst(CODE);
    expect(chip().length).toBeGreaterThan(0);
  });

  it("swallows the scanner's Enter so it cannot press a focused Checkout button", () => {
    render(<ScanModeHarness />);
    burst(CODE);
    const checkout = within(screen.getByRole("region", { name: "Cart" })).getByRole("button", { name: /checkout/i });
    checkout.focus();
    const enter = burst(CODE, checkout);
    expect(enter.defaultPrevented).toBe(true);
    expect(screen.getByText("2 items")).toBeTruthy();
  });

  it("leaves typing in another field, such as customer search, alone", () => {
    render(
      <>
        <input aria-label="Customer search" />
        <ScanModeHarness />
      </>,
    );
    const customerSearch = screen.getByLabelText("Customer search");
    customerSearch.focus();
    burst(CODE, customerSearch);
    expect(screen.getByText("0 items")).toBeTruthy();
    expect(chip()).toHaveLength(0);
  });

  it("does not add a second unit when the burst lands in the Barcode box, which has its own Enter", () => {
    render(<ScanModeHarness />);
    const box = within(screen.getByRole("form", { name: "Barcode" })).getByLabelText("Barcode");
    burst(CODE, box);
    expect(screen.getByText("0 items")).toBeTruthy();
  });

  it("stands down while the unknown-barcode sheet is open", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    render(<ScanModeHarness />);
    burst("6154000123457");
    expect(screen.getByRole("dialog", { name: /barcode not in your products/i })).toBeTruthy();
    burst(CODE);
    expect(screen.getByText("0 items")).toBeTruthy();
  });

  it("stands down while the POS has another flow open", () => {
    render(<ScanModeHarness paused />);
    burst(CODE);
    expect(screen.getByText("0 items")).toBeTruthy();
  });
});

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

import { fireEvent, render, screen, within } from "@testing-library/react";
import { clearPOSCartStorage } from "@/lib/hooks/use-pos-cart";
import { ScanModeHarness, scan } from "./helpers/scan-mode-harness";

function typeBarcode(code: string) {
  const form = screen.getByRole("form", { name: "Barcode" });
  fireEvent.change(within(form).getByLabelText("Barcode"), { target: { value: code } });
  fireEvent.click(within(form).getByRole("button", { name: "Add" }));
}

function logRows() {
  return within(screen.getByRole("region", { name: "Scan log" })).queryAllByRole("listitem");
}

describe("POS scan mode desktop layout", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    clearPOSCartStorage();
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

  it("lays out the scan-mode header, camera, barcode box and scan log", () => {
    render(<ScanModeHarness />);
    expect(screen.getByText("Scan mode")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Exit scan mode" })).toBeTruthy();
    expect(screen.getByLabelText("camera feed")).toBeTruthy();
    expect(screen.getByRole("form", { name: "Barcode" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Scan log" })).toBeTruthy();
  });

  it("gives the phone cart one heading, one item count and the main POS discount control", () => {
    render(<ScanModeHarness />);
    typeBarcode("222");
    const cart = screen.getByRole("region", { name: "Cart" });
    expect(within(cart).getAllByRole("heading")).toHaveLength(1);
    expect(within(cart).getAllByText(/^\d+ items?$/)).toHaveLength(1);

    fireEvent.click(within(cart).getByRole("button", { name: /add discount/i }));
    fireEvent.change(within(cart).getByPlaceholderText("0"), { target: { value: "500" } });
    expect(within(cart).getByText("₦1,000")).toBeTruthy();
  });

  it("adds a typed or USB-scanned code every time, with no duplicate window", () => {
    render(<ScanModeHarness />);
    typeBarcode("222");
    typeBarcode(" 222 ");
    expect(screen.getByText("2 items")).toBeTruthy();
    expect((within(screen.getByRole("form", { name: "Barcode" })).getByLabelText("Barcode") as HTMLInputElement).value).toBe("");
  });

  it("logs each scan newest first, with the result, and unknown codes in the log", () => {
    vi.setSystemTime(new Date(2026, 11, 19, 10, 42, 3));
    render(<ScanModeHarness />);
    typeBarcode("6154000123457");
    vi.setSystemTime(new Date(2026, 11, 19, 10, 42, 8));
    scan("222");

    const rows = logRows();
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain("10:42:08");
    expect(rows[0].textContent?.toLowerCase()).toContain("vitamin c");
    expect(rows[0].textContent).toContain("+1");
    expect(rows[1].textContent).toContain("6154000123457 · not in your products");
  });

  it("keeps only the last ten scans in the log", () => {
    render(<ScanModeHarness />);
    for (let i = 0; i < 12; i++) typeBarcode(`99${i}`);
    expect(logRows()).toHaveLength(10);
    expect(logRows()[0].textContent).toContain("9911");
  });

  it("adds a code once when a scanner ends it with Tab in the barcode box, keeping focus there", () => {
    render(<ScanModeHarness />);
    const box = within(screen.getByRole("form", { name: "Barcode" })).getByLabelText("Barcode") as HTMLInputElement;
    box.focus();
    fireEvent.change(box, { target: { value: "222" } });

    const tabAllowed = fireEvent.keyDown(box, { key: "Tab" });

    expect(tabAllowed).toBe(false);
    expect(screen.getByText("1 item")).toBeTruthy();
    expect(box.value).toBe("");
    expect(document.activeElement).toBe(box);
  });

  it("lets Tab move focus normally when the barcode box is empty", () => {
    render(<ScanModeHarness />);
    const box = within(screen.getByRole("form", { name: "Barcode" })).getByLabelText("Barcode");
    box.focus();

    expect(fireEvent.keyDown(box, { key: "Tab" })).toBe(true);
    expect(fireEvent.keyDown(box, { key: "Tab", shiftKey: true })).toBe(true);
    expect(logRows()).toHaveLength(0);
  });

  it("pauses and resumes the camera while the barcode box keeps working", () => {
    render(<ScanModeHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Pause camera" }));
    expect(screen.queryByLabelText("camera feed")).toBeNull();

    typeBarcode("222");
    expect(screen.getByText("1 item")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Resume camera" }));
    expect(screen.getByLabelText("camera feed")).toBeTruthy();
  });
});

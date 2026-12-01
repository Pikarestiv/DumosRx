import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { act } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ReceivePOPanel } from "@/components/procurement/receive-po-panel";
import type { PurchaseOrder } from "@/lib/db/local-database";

const toastInfo = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { info: toastInfo, success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));
vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeProfile: { uppercase_display_enabled: 0 } }),
}));
vi.mock("@/lib/hooks/use-permissions", () => ({ useHasPermission: () => true }));
vi.mock("@/lib/db/queries/categories", () => ({ getCategoryList: vi.fn(() => Promise.resolve([])) }));
vi.mock("@/lib/db/queries/backorders", () => ({ getOutstandingBackorders: () => Promise.resolve([]) }));
vi.mock("@/lib/hooks/use-dropped-receipt-signal", () => ({
  useDroppedReceiptSignal: () => ({ signal: null, dismiss: vi.fn() }),
}));

if (!window.HTMLElement.prototype.scrollIntoView) {
  window.HTMLElement.prototype.scrollIntoView = () => {};
}

function setTabletUp(matches: boolean) {
  window.matchMedia = ((query: string) => ({
    matches,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

const po = {
  id: "po-gs1",
  vendor_name: "Acme Distributors",
  status: "sent",
  type: "immediate",
  items: [
    {
      id: "item-1",
      product_id: "p1",
      product_name: "Panadol",
      base_unit: "Tablet",
      bulk_unit: "Carton",
      bulk_quantity: 3,
      units_per_bulk: 100,
      product_units_per_bulk: 100,
      unit_cost: 400,
      subtotal: 1200,
      quantity_received: 0,
      current_selling_price: 12.5,
    },
  ],
} as unknown as PurchaseOrder;

function wedgeType(input: HTMLInputElement, code: string) {
  for (const ch of code) {
    fireEvent.change(input, { target: { value: input.value + ch } });
  }
  fireEvent.keyDown(input, { key: "Enter" });
}

function scanAndConfirm(code: string) {
  const onConfirm = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ReceivePOPanel po={po} onBack={vi.fn()} onConfirm={onConfirm} />
    </QueryClientProvider>,
  );
  const lotInput = screen.getByLabelText<HTMLInputElement>("Lot or batch number for Panadol");
  wedgeType(lotInput, code);
  fireEvent.blur(lotInput);
  act(() => {
    screen.getByRole("button", { name: "Confirm & Receive" }).click();
  });
  const proceed = screen.queryByRole("button", { name: "Proceed Anyway" });
  if (proceed) act(() => proceed.click());
  const [, payload] = onConfirm.mock.calls[0];
  return { line: payload[0], lotInput };
}

describe.each([
  ["phone receiving card", false],
  ["tablet receiving ledger", true],
])("GS1 lot input fed one character at a time by a keyboard-wedge scanner (%s)", (_label, tabletUp) => {
  beforeEach(() => {
    toastInfo.mockClear();
    setTabletUp(tabletUp);
  });

  it("keeps the serial out of the lot when (21) follows (10)", () => {
    const { line, lotInput } = scanAndConfirm("(01)09501101530003(17)271130(10)LOT9(21)SN42");
    expect(line.lot_number).toBe("LOT9");
    expect(line.expiry_date).toBe("2027-11-30");
    expect(lotInput.value).toBe("LOT9");
    expect(toastInfo).toHaveBeenCalledTimes(1);
  });

  it("sets the expiry when (10) comes before (17)", () => {
    const { line } = scanAndConfirm("(01)09501101530003(10)LOT9(17)271130");
    expect(line.lot_number).toBe("LOT9");
    expect(line.expiry_date).toBe("2027-11-30");
    expect(toastInfo).toHaveBeenCalledTimes(1);
  });

  it("leaves the lot empty instead of storing the raw GS1 string when the code has an expiry but no batch", () => {
    const { line, lotInput } = scanAndConfirm("(01)09501101530003(17)271130");
    expect(line.lot_number).toBe("");
    expect(line.expiry_date).toBe("2027-11-30");
    expect(lotInput.value).toBe("");
  });

  it("parses the raw FNC1 form the same way", () => {
    const { line } = scanAndConfirm("01095011015300031727113010LOT9\x1d21SN42");
    expect(line.lot_number).toBe("LOT9");
    expect(line.expiry_date).toBe("2027-11-30");
    expect(toastInfo).toHaveBeenCalledTimes(1);
  });

  it("keeps the expiry and leaves the lot empty when a dropped separator makes the numeric lot undelimitable", () => {
    const { line, lotInput } = scanAndConfirm("010950110153000317261231102411170630");
    expect(line.lot_number).toBe("");
    expect(line.expiry_date).toBe("2026-12-31");
    expect(lotInput.value).toBe("");
  });

  it("keeps a typed plain lot as-is with no GS1 toast", () => {
    const { line } = scanAndConfirm("MANUAL-LOT-5");
    expect(line.lot_number).toBe("MANUAL-LOT-5");
    expect(line.expiry_date ?? "").toBe("");
    expect(toastInfo).not.toHaveBeenCalled();
  });
});

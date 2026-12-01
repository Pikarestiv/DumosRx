import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";

if (typeof HTMLElement !== "undefined" && !HTMLElement.prototype.setPointerCapture) {
  HTMLElement.prototype.setPointerCapture = () => {};
  HTMLElement.prototype.releasePointerCapture = () => {};
}

const printNodeSpy = vi.fn((_el: HTMLElement, _style: string) =>
  Promise.resolve(),
);

vi.mock("@/lib/utils/print-node", () => ({
  printNode: (el: HTMLElement, style: string) => printNodeSpy(el, style),
}));

vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({
    storeProfile: {
      name: "Dumos Pharmacy",
      currency: "NGN",
      tax_number: "TIN-123",
    },
  }),
}));

vi.mock("@/lib/context/auth-context", () => ({
  useAuth: () => ({
    isAdmin: true,
    user: { id: "u1", role: "store_owner" },
  }),
}));

vi.mock("@/lib/hooks/use-permissions", () => ({
  useHasPermission: () => true,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("@/lib/db/queries/sales", () => ({
  getTransactionDetails: vi.fn(() =>
    Promise.resolve({ items: [], returnsData: [], services: [] }),
  ),
}));

vi.mock("@/lib/db/queries/customers", () => ({
  getCustomerById: vi.fn(() => Promise.resolve(null)),
}));

import { usePrintReceipt } from "@/components/pos/use-print-receipt";
import { TransactionDetailsDialog } from "@/components/pos/transaction-details-dialog";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import type { ReceiptTransaction } from "@/components/pos/receipt-view";
import type { SaleWithDetails } from "@/lib/types/sale";

const sampleTxn: ReceiptTransaction = {
  id: "sale-1",
  date: "2026-12-01T10:00:00Z",
  items: [
    { id: "item-1", name: "Paracetamol 500mg", quantity: 2, unit_price: 500, subtotal: 1000 },
  ],
  subtotal: 1000,
  tax: 0,
  discount: 0,
  total: 1000,
  amountPaid: 1000,
  change: 0,
  paymentMethod: "cash",
  customer: null,
  cashier: "Ada",
};

function Harness() {
  const { print, portal, paperSize } = usePrintReceipt();
  return (
    <div>
      <span data-testid="default-size">{paperSize}</span>
      <button type="button" onClick={() => print(sampleTxn, "receipt")}>
        Default Print
      </button>
      <button type="button" onClick={() => print(sampleTxn, "tax", "a4")}>
        Override A4 Tax
      </button>
      {portal}
    </div>
  );
}

describe("One-time receipt paper size override", () => {
  beforeEach(() => {
    printNodeSpy.mockClear();
    localStorage.clear();
  });

  it("uses A4 page style for a one-time override without changing stored thermal setting", async () => {
    localStorage.setItem(STORAGE_KEYS.receiptPaperSize, "thermal");
    render(<Harness />);

    expect(screen.getByTestId("default-size").textContent).toBe("thermal");

    fireEvent.click(screen.getByRole("button", { name: "Override A4 Tax" }));
    await waitFor(() => expect(printNodeSpy).toHaveBeenCalledTimes(1));
    const [, pageStyle] = printNodeSpy.mock.calls[0] as unknown as [HTMLElement, string];
    expect(pageStyle).toContain("size: A4");
    expect(localStorage.getItem(STORAGE_KEYS.receiptPaperSize)).toBe("thermal");

    fireEvent.click(screen.getByRole("button", { name: "Default Print" }));
    await waitFor(() => expect(printNodeSpy).toHaveBeenCalledTimes(2));
    const [, defaultStyle] = printNodeSpy.mock.calls[1] as unknown as [HTMLElement, string];
    expect(defaultStyle).toContain("size: 80mm auto");
  });

  it("exposes one-time alternate paper options in TransactionDetailsDialog Print Receipt dropdown", async () => {
    localStorage.setItem(STORAGE_KEYS.receiptPaperSize, "thermal");
    const sale = {
      id: "sale-99",
      transaction_number: "RCP-099",
      transaction_date: "2026-12-01T10:00:00Z",
      total_amount: 2500,
      subtotal: 2500,
      tax_amount: 0,
      discount_amount: 0,
      amount_paid: 2500,
      payment_method: "cash",
      payment_status: "paid",
      store_id: "s1",
    } as unknown as SaleWithDetails;

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <TransactionDetailsDialog
          sale={sale}
          open={true}
          onOpenChange={vi.fn()}
        />
      </QueryClientProvider>,
    );

    const moreBtn = await screen.findByRole("button", {
      name: "More print options",
    });
    fireEvent.pointerDown(moreBtn);

    const a4ReceiptOption = await screen.findByRole("menuitem", {
      name: "Print Receipt (A4)",
    });
    expect(
      screen.getByRole("menuitem", { name: "Print Tax Invoice (A4)" }),
    ).toBeTruthy();

    fireEvent.click(a4ReceiptOption);
    await waitFor(() => expect(printNodeSpy).toHaveBeenCalledTimes(1));
    const [, pageStyle] = printNodeSpy.mock.calls[0] as unknown as [HTMLElement, string];
    expect(pageStyle).toContain("size: A4");
  });
});

import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import initSqlJs, { type Database } from "sql.js";
import type { SaleWithDetails } from "@/lib/types/sale";

if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}
if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: true,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));
vi.mock("@/lib/context/auth-context", () => ({
  useAuth: () => ({ user: { id: "cashier-1", name: "Cashier" } }),
}));
vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeType: "restaurant" }),
}));

import { ReturnDialog } from "@/components/pos/return-dialog";

describe("ReturnDialog parent/child selection UI", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
    core.setActiveStoreId("store-ret-ui-1");
    localStorage.setItem("dumos_user", JSON.stringify({ id: "cashier-1" }));
  });

  beforeEach(() => {
    db.run(
      "DELETE FROM return_items; DELETE FROM returns; DELETE FROM sale_item_batches; DELETE FROM sale_items; DELETE FROM sales; DELETE FROM products;",
    );
    db.run(
      `INSERT INTO products (id, name, selling_price, track_stock, is_addon, store_id, _deleted)
       VALUES ('pizza', 'Chicken Pizza', 7000, 0, NULL, 'store-ret-ui-1', 0),
              ('cheese', 'Extra Cheese', 500, 0, 1, 'store-ret-ui-1', 0),
              ('chicken', 'Chicken Topping', 1000, 0, 1, 'store-ret-ui-1', 0)`,
    );
    db.run(
      `INSERT INTO sales (id, store_id, user_id, transaction_number, subtotal, discount_total, tax_amount, total_amount, amount_paid, payment_method, _deleted)
       VALUES ('sale-ui-1', 'store-ret-ui-1', 'cashier-1', 'DRX-UI-1', 8500, 500, 0, 8000, 8000, 'cash', 0)`,
    );
    db.run(
      `INSERT INTO sale_items (id, sale_id, parent_line_id, product_id, product_name, quantity, unit_price, total_price, _deleted)
       VALUES ('si-p1', 'sale-ui-1', NULL, 'pizza', 'Chicken Pizza', 1, 7000, 7000, 0),
              ('si-c1', 'sale-ui-1', 'si-p1', 'cheese', 'Extra Cheese', 1, 500, 500, 0),
              ('si-c2', 'sale-ui-1', 'si-p1', 'chicken', 'Chicken Topping', 1, 1000, 1000, 0)`,
    );
  });

  function renderDialog(saleId = "sale-ui-1", total = 8000, subtotal = 8500, discount = 500) {
    const sale: SaleWithDetails = {
      id: saleId,
      transaction_number: "DRX-UI-1",
      subtotal,
      discount_total: discount,
      tax_amount: 0,
      total_amount: total,
      payment_method: "cash",
    };
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
        <ReturnDialog open onOpenChange={vi.fn()} sale={sale} onSuccess={vi.fn()} currencyCode="NGN" />
      </QueryClientProvider>,
    );
  }

  it("renders child add-ons indented beneath parent and allows child-only or parent+extras selection", async () => {
    renderDialog();

    const childRow = await screen.findByText(/chicken topping/i);
    const tr = childRow.closest("tr");
    expect(tr?.getAttribute("data-parent-line-id")).toBe("si-p1");

    // Select only Chicken Topping (child-only return).
    const chickenCheckbox = tr?.querySelector('input[type="checkbox"]') as HTMLInputElement;
    fireEvent.click(chickenCheckbox);
    expect(chickenCheckbox.checked).toBe(true);

    // Parent checkbox stays unchecked until toggled; toggling "Include linked extras" selects both children with parent.
    const parentRow = document.querySelector("tr[data-sale-item-id='si-p1']") as HTMLElement;
    const parentCheckbox = parentRow.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(parentCheckbox.checked).toBe(false);

    // Deselect chicken first, enable Include linked extras, then toggle parent ON.
    fireEvent.click(chickenCheckbox);
    fireEvent.click(screen.getByLabelText(/include linked extras/i));
    fireEvent.click(parentCheckbox);

    const cheeseCheckbox = (
      document.querySelector("tr[data-sale-item-id='si-c1']")?.querySelector('input[type="checkbox"]')
    ) as HTMLInputElement;
    expect(parentCheckbox.checked).toBe(true);
    expect(cheeseCheckbox.checked).toBe(true);
    expect(chickenCheckbox.checked).toBe(true);
  });

  it("scales the linked extra's return quantity down with the main item's quantity", async () => {
    db.run("DELETE FROM sale_items; DELETE FROM sales;");
    db.run(
      `INSERT INTO sales (id, store_id, user_id, transaction_number, subtotal, discount_total, tax_amount, total_amount, amount_paid, payment_method, _deleted)
       VALUES ('sale-ui-1', 'store-ret-ui-1', 'cashier-1', 'DRX-UI-1', 15000, 0, 0, 15000, 15000, 'cash', 0)`,
    );
    db.run(
      `INSERT INTO sale_items (id, sale_id, parent_line_id, product_id, product_name, quantity, unit_price, total_price, _deleted)
       VALUES ('si-p1', 'sale-ui-1', NULL, 'pizza', 'Chicken Pizza', 2, 7000, 14000, 0),
              ('si-c1', 'sale-ui-1', 'si-p1', 'cheese', 'Extra Cheese', 2, 500, 1000, 0)`,
    );
    renderDialog("sale-ui-1", 15000, 15000, 0);

    const parentRow = (await waitFor(() => {
      const el = document.querySelector("tr[data-sale-item-id='si-p1']");
      if (!el) throw new Error("not rendered");
      return el;
    })) as HTMLElement;
    fireEvent.click(screen.getByRole("checkbox", { name: /include linked extras/i }));
    fireEvent.click(parentRow.querySelector('input[type="checkbox"]') as HTMLInputElement);
    expect(screen.getByTestId("return-refund-preview").textContent).toContain("15,000");

    const decrease = parentRow.querySelector("button[aria-label='Decrease return quantity']") as HTMLButtonElement;
    fireEvent.click(decrease);

    expect(screen.getByTestId("return-refund-preview").textContent).toContain("7,500");
  });

  it("keys selection independently by sale_items.id and surfaces remaining cumulative refund cap", async () => {
    // Two identical pizzas each with their own Extra Cheese line, plus a prior 7900 refund out of 8000 total.
    db.run(
      `INSERT INTO sale_items (id, sale_id, parent_line_id, product_id, product_name, quantity, unit_price, total_price, _deleted)
       VALUES ('si-p2', 'sale-ui-1', NULL, 'pizza', 'Chicken Pizza', 1, 7000, 7000, 0),
              ('si-c3', 'sale-ui-1', 'si-p2', 'cheese', 'Extra Cheese', 1, 500, 500, 0)`,
    );
    db.run(
      `INSERT INTO returns (id, sale_id, user_id, total_refunded, created_at, _deleted)
       VALUES ('ret-prior', 'sale-ui-1', 'cashier-1', 7900, '2026-01-01', 0)`,
    );

    renderDialog();

    const cheeseRow2 = (await waitFor(() => {
      const el = document.querySelector("tr[data-sale-item-id='si-c3']");
      if (!el) throw new Error("not rendered");
      return el;
    })) as HTMLElement;
    const cheeseCheckbox1 = document
      .querySelector("tr[data-sale-item-id='si-c1']")
      ?.querySelector('input[type="checkbox"]') as HTMLInputElement;
    const cheeseCheckbox2 = cheeseRow2.querySelector('input[type="checkbox"]') as HTMLInputElement;

    fireEvent.click(cheeseCheckbox2);
    expect(cheeseCheckbox2.checked).toBe(true);
    expect(cheeseCheckbox1.checked).toBe(false);

    // Remaining refundable out of 8000 after 7900 already refunded is capped at 100.
    expect(screen.getByTestId("return-refund-preview").textContent).toContain("100");
  });

  it("resets selection when closed and excludes already-fully-returned lines upon reopening", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const sale: SaleWithDetails = {
      id: "sale-ui-1",
      transaction_number: "DRX-UI-1",
      subtotal: 8500,
      discount_total: 500,
      tax_amount: 0,
      total_amount: 8000,
      payment_method: "cash",
    };

    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <ReturnDialog open onOpenChange={vi.fn()} sale={sale} onSuccess={vi.fn()} currencyCode="NGN" />
      </QueryClientProvider>,
    );

    const parentRow = (await waitFor(() => {
      const el = document.querySelector("tr[data-sale-item-id='si-p1']");
      if (!el) throw new Error("not rendered");
      return el;
    })) as HTMLElement;
    const parentCheckbox = parentRow.querySelector('input[type="checkbox"]') as HTMLInputElement;
    fireEvent.click(parentCheckbox);
    expect(parentCheckbox.checked).toBe(true);

    // Record return of si-p1 and simulate dialog closing then reopening on the same sale.
    db.run(
      `INSERT INTO returns (id, sale_id, user_id, total_refunded, created_at, _deleted)
       VALUES ('ret-p1', 'sale-ui-1', 'cashier-1', 6588, '2026-01-01', 0)`,
    );
    db.run(
      `INSERT INTO return_items (id, return_id, sale_item_id, product_id, quantity, unit_price, subtotal, _deleted)
       VALUES ('ri-p1', 'ret-p1', 'si-p1', 'pizza', 1, 7000, 7000, 0)`,
    );

    rerender(
      <QueryClientProvider client={queryClient}>
        <ReturnDialog open={false} onOpenChange={vi.fn()} sale={sale} onSuccess={vi.fn()} currencyCode="NGN" />
      </QueryClientProvider>,
    );
    await queryClient.invalidateQueries();
    rerender(
      <QueryClientProvider client={queryClient}>
        <ReturnDialog open onOpenChange={vi.fn()} sale={sale} onSuccess={vi.fn()} currencyCode="NGN" />
      </QueryClientProvider>,
    );

    const reopenedParentCheckbox = (await waitFor(() => {
      const cb = document.querySelector("tr[data-sale-item-id='si-p1'] input[type='checkbox']") as HTMLInputElement | null;
      if (!cb || !cb.disabled) throw new Error("not updated");
      return cb;
    }));
    expect(reopenedParentCheckbox.checked).toBe(false);

    const cheeseCheckbox = document.querySelector("tr[data-sale-item-id='si-c1'] input[type='checkbox']") as HTMLInputElement;
    fireEvent.click(cheeseCheckbox);
    expect(screen.getByTestId("return-refund-preview").textContent).toContain("470");
    expect(screen.getByTestId("return-refund-preview").textContent).not.toContain("7,");
  });
});

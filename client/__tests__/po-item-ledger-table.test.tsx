import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { POItemLedgerTable, type POLineItemDraft } from "@/components/procurement/po-item-ledger-table";
import { POItemCardList } from "@/components/procurement/po-item-card-list";
import type { POProduct } from "@/lib/db/queries/procurement";
import { LAST_COST_HINT } from "@/lib/constants/cost-hints";

const storeProfile = vi.hoisted(() => ({ currency: "NGN", expiry_warning_days: undefined as number | undefined }));

vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeProfile }),
}));

const product: POProduct = {
  id: "p1",
  name: "Oud Noir",
  bulk_unit: "Unit",
  base_unit: "Unit",
  units_per_bulk: 1,
  cost_price: 2200,
  stock_quantity: 14,
  selling_price: 3000,
};

function line(overrides: Partial<POLineItemDraft> = {}): POLineItemDraft {
  return {
    id: "l1",
    product_id: "p1",
    product_name: "Oud Noir",
    bulk_unit: "Unit",
    bulk_quantity: 15,
    units_per_bulk: 1,
    unit_cost: 2200,
    subtotal: 33000,
    ...overrides,
  };
}

function renderTable(opts: {
  item?: POLineItemDraft;
  baseline?: POLineItemDraft;
  canViewCost?: boolean;
  onRevertField?: (lineId: string, field: string) => void;
} = {}) {
  const item = opts.item ?? line();
  return render(
    <POItemLedgerTable
      rows={[{ item, index: 0 }]}
      products={[product]}
      onUpdateItem={() => {}}
      onRemoveItem={() => {}}
      baseline={opts.baseline ? new Map([["l1", opts.baseline]]) : undefined}
      onRevertField={opts.onRevertField ?? (() => {})}
      canViewCost={opts.canViewCost}
    />,
  );
}

const describedBy = (el: HTMLElement) =>
  (el.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ");

const cellOf = (el: HTMLElement) => el.closest('[role="cell"]') as HTMLElement;

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  storeProfile.expiry_warning_days = undefined;
});

describe("purchase order item table", () => {
  it("shows stock and the last cost as captions tied to their inputs", () => {
    renderTable();
    expect(describedBy(screen.getByRole("spinbutton", { name: "Received for Oud Noir" }))).toBe("Stock on hand 14");
    expect(describedBy(screen.getByRole("spinbutton", { name: "New Cost for Oud Noir" }))).toBe("Last cost, from your most recent batch: ₦2,200");
    expect(screen.getByText("Stock 14")).toBeTruthy();
    expect(screen.getByText("Last cost ₦2,200")).toBeTruthy();
    expect(screen.queryByText(/^Now /)).toBeNull();
  });

  it("drops the Stock and Last Cost columns and puts Sell Price before Total", () => {
    renderTable();
    const headers = screen.getAllByRole("columnheader").map((h) => h.textContent?.trim()).filter(Boolean);
    expect(headers).toEqual(["Item", "Received", "New Cost", "Expiry", "Lot/Batch", "Sell Price", "Total"]);
  });

  it("gives Expiry and Lot an empty caption line so every input sits on the same baseline", () => {
    renderTable();
    for (const name of ["Received for Oud Noir", "New Cost for Oud Noir", "Expiry date for Oud Noir", "Lot or batch number for Oud Noir"]) {
      const cell = cellOf(screen.getByLabelText(name));
      expect(cell.querySelectorAll('[data-slot="po-field-caption"]')).toHaveLength(1);
    }
    const expiryCaption = cellOf(screen.getByLabelText("Expiry date for Oud Noir")).querySelector('[data-slot="po-field-caption"]');
    expect(expiryCaption?.textContent).toBe("");
  });

  it("says in the New Cost header tooltip what Last cost is, and that it is not the average", () => {
    renderTable();
    fireEvent.focus(screen.getByRole("columnheader", { name: "New Cost" }));
    expect(LAST_COST_HINT).toContain("most recent batch");
    expect(LAST_COST_HINT).toContain("average cost");
    expect(LAST_COST_HINT).not.toMatch(/^Average cost/);
  });

  it("shows no current cost anywhere to a role without cost visibility", () => {
    renderTable({ canViewCost: false });
    expect(screen.queryByText(/2,200/)).toBeNull();
    const newCost = screen.getByRole("spinbutton", { name: "New Cost for Oud Noir" });
    expect(describedBy(newCost)).toBe("");
    expect(cellOf(newCost).querySelectorAll('[data-slot="po-field-caption"]')).toHaveLength(1);
    expect(describedBy(screen.getByRole("spinbutton", { name: "Received for Oud Noir" }))).toBe("Stock on hand 14");
  });

  it("offers a revert icon only on the field that changed, naming the old value", () => {
    const onRevertField = vi.fn();
    renderTable({ baseline: line({ bulk_quantity: 0, expiry_date: "2027-12-19" }), item: line({ expiry_date: "" }), onRevertField });
    const buttons = screen.getAllByRole("button", { name: /^Revert / });
    expect(buttons.map((b) => b.getAttribute("aria-label"))).toEqual([
      "Revert received for Oud Noir, was 0",
      "Revert expiry for Oud Noir, was 19/12/2027",
    ]);
    fireEvent.click(buttons[1]);
    expect(onRevertField).toHaveBeenCalledWith("l1", "expiry_date");
  });

  it("says blank for a cleared field and offers nothing when nothing changed", () => {
    renderTable({ baseline: line(), item: line({ cost_price_override: 2500 }) });
    expect(screen.getByRole("button", { name: "Revert new cost for Oud Noir, was blank" })).toBeTruthy();
    cleanup();
    renderTable({ baseline: line() });
    expect(screen.queryByRole("button", { name: /^Revert / })).toBeNull();
  });

  it("keeps the revert icon out of the tab order", () => {
    renderTable({ baseline: line({ bulk_quantity: 0 }) });
    const row = cellOf(screen.getByLabelText("Received for Oud Noir")).parentElement as HTMLElement;
    const tabbable = Array.from(row.querySelectorAll<HTMLElement>("input, button"))
      .filter((el) => el.tabIndex >= 0)
      .map((el) => el.getAttribute("aria-label"));
    expect(tabbable.filter((l) => l?.startsWith("Revert"))).toEqual([]);
    const inputs = tabbable.filter((l) => /^(Received|New Cost|Expiry date|Lot or batch)/.test(l ?? ""));
    expect(inputs).toEqual([
      "Received for Oud Noir",
      "New Cost for Oud Noir",
      "Expiry date for Oud Noir",
      "Lot or batch number for Oud Noir",
    ]);
  });
});

describe("purchase order item cards", () => {
  it("uses the same revert icon and hides current cost without cost visibility", () => {
    const onRevertField = vi.fn();
    render(
      <POItemCardList
        rows={[{ item: line({ lot_number: "AB-1" }), index: 0 }]}
        products={[product]}
        onUpdateItem={() => {}}
        onRemoveItem={() => {}}
        baseline={new Map([["l1", line()]])}
        onRevertField={onRevertField}
        canViewCost={false}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Revert lot/batch for Oud Noir, was blank" }));
    expect(onRevertField).toHaveBeenCalledWith("l1", "lot_number");
    expect(screen.queryByText(/2,200/)).toBeNull();
    expect(screen.getByText(/Stock: 14/)).toBeTruthy();
  });

  it("falls back to Unit(s) under the product name when the product has no bulk unit", () => {
    renderTable({ item: line({ bulk_unit: "" }) });
    expect(screen.getByText("Unit(s)")).toBeTruthy();
    expect(screen.queryByText("(s)")).toBeNull();
  });

  describe("room for an edited field's revert icon", () => {
    it("gives the Received input room for a four digit quantity beside the icon", () => {
      renderTable();
      expect(screen.getByRole("spinbutton", { name: "Received for Oud Noir" }).className).toContain("w-20");
    });

    it("makes the Expiry column wide enough for a full date beside the icon and the calendar button", () => {
      renderTable();
      const row = screen.getByRole("spinbutton", { name: "Received for Oud Noir" }).closest('[role="row"]') as HTMLElement;
      expect(row.className).toContain("168px");
    });
  });

  describe("expiry countdown caption", () => {
    const expiryInput = () => screen.getByLabelText("Expiry date for Oud Noir");
    const captionOf = () => cellOf(expiryInput()).querySelector('[data-slot="po-field-caption"]') as HTMLElement;

    it("shows days away in the alert colour when inside the store's expiry window", () => {
      vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 2, 12) });
      renderTable({ item: line({ expiry_date: "2027-01-16" }) });
      expect(captionOf().textContent).toContain("in 45 days");
      expect(captionOf().className).toContain("text-destructive");
    });

    it("stays muted when the date is beyond the store's expiry window", () => {
      vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 2, 12) });
      storeProfile.expiry_warning_days = 30;
      renderTable({ item: line({ expiry_date: "2027-01-16" }) });
      expect(captionOf().textContent).toContain("in 45 days");
      expect(captionOf().className).not.toContain("text-destructive");
    });

    it("turns red only for today or earlier when the store set no early warning", () => {
      vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 2, 12) });
      storeProfile.expiry_warning_days = 0;
      renderTable({ item: line({ expiry_date: "2026-12-03" }) });
      expect(captionOf().textContent).toContain("in 1 day");
      expect(captionOf().className).not.toContain("text-destructive");
    });

    it("leaves the caption empty with no expiry date", () => {
      renderTable();
      expect(captionOf().textContent).toBe("");
    });

    it("links the caption to the expiry input for screen readers", () => {
      vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 2, 12) });
      renderTable({ item: line({ expiry_date: "2027-01-16" }) });
      expect(describedBy(expiryInput())).toBe("Expires in 45 days, within your 90-day expiry alert");
    });

    it("shows the same countdown on the phone card", () => {
      vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 2, 12) });
      render(
        <POItemCardList
          rows={[{ item: line({ expiry_date: "2027-01-16" }), index: 0 }]}
          products={[product]}
          onUpdateItem={() => {}}
          onRemoveItem={() => {}}
        />,
      );
      expect(screen.getByText("in 45 days")).toBeTruthy();
    });
  });
});

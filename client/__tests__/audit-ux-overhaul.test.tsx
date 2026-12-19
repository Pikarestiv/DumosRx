import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { createRef, useState } from "react";
import type { AuditItem } from "@/components/stock-batch/stock-audits";
import { parseProductLocations } from "@/lib/utils/product-locations";
import {
  ALL_AUDIT_LOCATIONS,
  buildAuditLocationOptions,
  selectAuditLocationItems,
} from "@/components/stock-batch/audit-derivations";
import { findAuditItemByScanCode } from "@/components/stock-batch/use-audit-scan-jump";

const scrollToIndex = vi.fn();

vi.mock("@/hooks/use-media-query", () => ({
  useMediaQuery: () => true,
}));

vi.mock("@/lib/hooks/use-permissions", () => ({
  useHasPermission: () => true,
}));

vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({
    storeProfile: { id: "s1", name: "Dumos Pharmacy", currency: "NGN", uppercase_display_enabled: 0 },
    t: (k: string) => k,
  }),
}));

vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count, estimateSize }: { count: number; estimateSize: () => number }) => ({
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        key: index,
        index,
        start: index * estimateSize(),
        size: estimateSize(),
      })),
    getTotalSize: () => count * estimateSize(),
    measureElement: () => {},
    scrollToIndex,
  }),
}));

vi.mock("@/components/scanner/barcode-camera", () => import("./helpers/barcode-camera-stand-in"));

import { AuditLedgerStep } from "@/components/stock-batch/audit-ledger-step";

const multiLocItem: AuditItem = {
  id: "p-multi",
  name: "Augmentin 625mg",
  sku: "AUG-625",
  barcode: "5012345678900",
  batchNumbers: ["LOT-AUG-01", "LOT-AUG-02"],
  locations: ["Shelf A2", "Back Store", "Dispensary Counter"],
  baseUnit: "Pack",
  bulkUnit: "Carton",
  unitsPerBulk: 20,
  category: "Antibiotics",
  systemQty: 15,
  countedQty: undefined,
  costPrice: 4500,
  sellingPrice: 6000,
};

const fridgeItem: AuditItem = {
  id: "p-fridge",
  name: "Insulin Mixtard",
  sku: "INS-001",
  barcode: "8901112223334",
  locations: ["Fridge 1"],
  category: "Endocrine",
  systemQty: 6,
  countedQty: 5,
  counted: true,
  costPrice: 8000,
  sellingPrice: 10500,
};

function StatefulLedgerHarness({
  initialItems = [multiLocItem, fridgeItem],
  onCountRow = vi.fn(),
}: {
  initialItems?: AuditItem[];
  onCountRow?: (id: string, qty?: number) => void;
}) {
  const [selectedCategory, setSelectedCategory] = useState("__all__");
  const [selectedLocation, setSelectedLocation] = useState(ALL_AUDIT_LOCATIONS);
  const [countStatus, setCountStatus] = useState<"all" | "counted" | "uncounted" | "differences">("all");
  const [search, setSearch] = useState("");

  const visible = selectAuditLocationItems(initialItems, selectedLocation).filter(
    (item) =>
      !search.trim() ||
      item.name.toLowerCase().includes(search.trim().toLowerCase()) ||
      item.sku.toLowerCase().includes(search.trim().toLowerCase()),
  );

  return (
    <AuditLedgerStep
      items={visible}
      allItems={initialItems}
      totalItems={initialItems.length}
      isLoading={false}
      presync={{ state: "ready", error: null, notice: null, retry: vi.fn(), countAnyway: vi.fn() }}
      onUpdateItem={vi.fn()}
      onCountRow={onCountRow}
      onClearCount={vi.fn()}
      categories={[
        { id: "Antibiotics", label: "Antibiotics", count: 1 },
        { id: "Endocrine", label: "Endocrine", count: 1 },
      ]}
      selectedCategory={selectedCategory}
      setSelectedCategory={setSelectedCategory}
      locations={buildAuditLocationOptions(initialItems)}
      selectedLocation={selectedLocation}
      setSelectedLocation={setSelectedLocation}
      countStatus={countStatus}
      setCountStatus={setCountStatus}
      countedCount={1}
      search={search}
      setSearch={setSearch}
      scrollElementRef={createRef<HTMLDivElement>()}
      sort={{ sortKey: null, direction: "asc", toggleSort: vi.fn() }}
    />
  );
}

describe("Stock Audit UX Overhaul", () => {
  beforeEach(() => {
    scrollToIndex.mockClear();
  });

  it("parses and deduplicates multiple product + batch locations while matching all 3 in filter", () => {
    const locs = parseProductLocations("Shelf A2, Back Store; shelf a2", "Dispensary Counter, Back Store");
    expect(locs).toEqual(["Shelf A2", "Back Store", "Dispensary Counter"]);

    const options = buildAuditLocationOptions([multiLocItem, fridgeItem]);
    expect(options.map((o) => o.label)).toEqual([
      "Back Store",
      "Dispensary Counter",
      "Fridge 1",
      "Shelf A2",
    ]);

    expect(selectAuditLocationItems([multiLocItem, fridgeItem], "Shelf A2").map((i) => i.id)).toEqual(["p-multi"]);
    expect(selectAuditLocationItems([multiLocItem, fridgeItem], "Back Store").map((i) => i.id)).toEqual(["p-multi"]);
    expect(selectAuditLocationItems([multiLocItem, fridgeItem], "Dispensary Counter").map((i) => i.id)).toEqual(["p-multi"]);
  });

  it("supports Blind Count mode without leaking systemQty via columns, placeholders, ticks, or +1", () => {
    const onCountRow = vi.fn();
    render(<StatefulLedgerHarness onCountRow={onCountRow} />);

    expect(screen.getByText("System Qty")).toBeTruthy();
    expect(screen.getByText("Diff Qty")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Blind Count/i }));

    expect(screen.queryByText("System Qty")).toBeNull();
    expect(screen.queryByText("Diff Qty")).toBeNull();
    expect(screen.queryByText("Totals")).toBeNull();

    const augInput = screen.getByLabelText("Counted quantity for Augmentin 625mg") as HTMLInputElement;
    expect(augInput.placeholder).toBe("Qty");

    const augTick = screen.getByLabelText("Mark Augmentin 625mg as counted") as HTMLButtonElement;
    expect(augTick.disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Increase counted quantity for Augmentin 625mg" }));
    expect(onCountRow).toHaveBeenCalledWith("p-multi", 1);
  });

  it("renders POS-style +/- steppers and bulk unit conversion hint without auto-incrementing on scan", () => {
    const onCountRow = vi.fn();
    render(<StatefulLedgerHarness onCountRow={onCountRow} />);

    expect(screen.getByText("1 Carton = 20 Pack")).toBeTruthy();

    const minusAug = screen.getByRole("button", { name: "Decrease counted quantity for Augmentin 625mg" }) as HTMLButtonElement;
    expect(minusAug.disabled).toBe(true);

    const minusInsulin = screen.getByRole("button", { name: "Decrease counted quantity for Insulin Mixtard" });
    fireEvent.click(minusInsulin);
    expect(onCountRow).toHaveBeenCalledWith("p-fridge", 4);

    const plusInsulin = screen.getByRole("button", { name: "Increase counted quantity for Insulin Mixtard" });
    fireEvent.click(plusInsulin);
    expect(onCountRow).toHaveBeenCalledWith("p-fridge", 6);
  });

  it("steps an uncounted row up from the system quantity it shows as the placeholder, not from zero", () => {
    const onCountRow = vi.fn();
    render(<StatefulLedgerHarness onCountRow={onCountRow} />);

    const augInput = screen.getByLabelText("Counted quantity for Augmentin 625mg") as HTMLInputElement;
    expect(augInput.placeholder).toBe("15");

    fireEvent.click(screen.getByRole("button", { name: "Increase counted quantity for Augmentin 625mg" }));
    expect(onCountRow).toHaveBeenCalledWith("p-multi", 16);
    expect(onCountRow).not.toHaveBeenCalledWith("p-multi", 1);
  });

  it("jumps to the matching row on barcode or lot scan without +1 incrementing", () => {
    const onCountRow = vi.fn();
    render(<StatefulLedgerHarness onCountRow={onCountRow} />);

    expect(findAuditItemByScanCode([multiLocItem, fridgeItem], "LOT-AUG-02")?.id).toBe("p-multi");

    const searchInput = screen.getByPlaceholderText(/Search name, SKU, or scan barcode/i);
    fireEvent.change(searchInput, { target: { value: "8901112223334" } });
    fireEvent.keyDown(searchInput, { key: "Enter" });

    expect(scrollToIndex).toHaveBeenCalledWith(1, { align: "center" });
    expect(onCountRow).not.toHaveBeenCalled();
  });

  it("jumps to the matching row when the camera reads a code, and closes the scanner", async () => {
    Object.defineProperty(navigator, "permissions", { configurable: true, value: undefined });
    const onCountRow = vi.fn();
    render(<StatefulLedgerHarness onCountRow={onCountRow} />);
    scrollToIndex.mockClear();

    fireEvent.click(screen.getByRole("button", { name: "Scan barcode to jump to item" }));
    fireEvent.click(await screen.findByRole("button", { name: "Enable Camera" }));
    fireEvent.change(screen.getByLabelText("camera feed"), { target: { value: "8901112223334" } });

    expect(scrollToIndex).toHaveBeenCalledWith(1, { align: "center" });
    expect(screen.queryByLabelText("camera feed")).toBeNull();
    expect(onCountRow).not.toHaveBeenCalled();
  });
});

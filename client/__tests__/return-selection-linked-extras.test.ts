import { describe, it, expect } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useReturnSelection } from "@/components/pos/use-return-selection";
import type { SaleItemDetail } from "@/lib/types/sale";

const line = (overrides: Partial<SaleItemDetail> & Pick<SaleItemDetail, "id" | "quantity">): SaleItemDetail => ({
  sale_id: "sale-1",
  product_id: overrides.id,
  unit_price: 100,
  total_price: 100 * overrides.quantity,
  parent_line_id: null,
  returned_quantity: 0,
  ...overrides,
});

const returnQty = (result: { current: ReturnType<typeof useReturnSelection> }, id: string) =>
  result.current.itemsToReturn.find((entry) => entry.id === id)?.returnQuantity;

describe("useReturnSelection with linked extras", () => {
  it("returns one cheese when one of two burgers with cheese is returned", () => {
    const items = [
      line({ id: "burger", quantity: 2 }),
      line({ id: "cheese", quantity: 2, parent_line_id: "burger" }),
    ];
    const { result } = renderHook(() => useReturnSelection(items, []));

    act(() => result.current.handleToggleItem("burger", 2, true));
    expect(returnQty(result, "cheese")).toBe(2);

    act(() => result.current.handleQtyChange("burger", 1, 2, true));
    expect(returnQty(result, "burger")).toBe(1);
    expect(returnQty(result, "cheese")).toBe(1);

    act(() => result.current.handleQtyChange("burger", 2, 2, true));
    expect(returnQty(result, "cheese")).toBe(2);
  });

  it("scales by the per-unit add-on quantity (two cheese per burger)", () => {
    const items = [
      line({ id: "burger", quantity: 3 }),
      line({ id: "cheese", quantity: 6, parent_line_id: "burger" }),
    ];
    const { result } = renderHook(() => useReturnSelection(items, []));

    act(() => result.current.handleToggleItem("burger", 3, true));
    act(() => result.current.handleQtyChange("burger", 1, 3, true));

    expect(returnQty(result, "cheese")).toBe(2);
  });

  it("pre-fills the child from the parent's already-entered quantity when toggled on", () => {
    const items = [
      line({ id: "burger", quantity: 2 }),
      line({ id: "cheese", quantity: 2, parent_line_id: "burger" }),
    ];
    const { result } = renderHook(() => useReturnSelection(items, []));

    act(() => result.current.handleQtyChange("burger", 1, 2, false));
    act(() => result.current.handleToggleItem("burger", 2, true));
    act(() => result.current.handleToggleItem("burger", 2, true));

    expect(returnQty(result, "burger")).toBe(1);
    expect(returnQty(result, "cheese")).toBe(1);
  });

  it("caps the scaled child at its remaining returnable quantity", () => {
    const items = [
      line({ id: "burger", quantity: 2 }),
      line({ id: "cheese", quantity: 4, parent_line_id: "burger", returned_quantity: 3 }),
    ];
    const { result } = renderHook(() => useReturnSelection(items, []));

    act(() => result.current.handleToggleItem("burger", 2, true));
    expect(returnQty(result, "cheese")).toBe(1);

    act(() => result.current.handleQtyChange("burger", 1, 2, true));
    expect(returnQty(result, "cheese")).toBe(1);
  });

  it("leaves children alone when linked extras are off", () => {
    const items = [
      line({ id: "burger", quantity: 2 }),
      line({ id: "cheese", quantity: 2, parent_line_id: "burger" }),
    ];
    const { result } = renderHook(() => useReturnSelection(items, []));

    act(() => result.current.handleToggleItem("cheese", 2, false));
    act(() => result.current.handleToggleItem("burger", 2, false));
    act(() => result.current.handleQtyChange("burger", 1, 2, false));

    expect(returnQty(result, "burger")).toBe(1);
    expect(returnQty(result, "cheese")).toBe(2);
  });

  it("does not resize an unselected child when the parent quantity changes", () => {
    const items = [
      line({ id: "burger", quantity: 2 }),
      line({ id: "cheese", quantity: 2, parent_line_id: "burger" }),
    ];
    const { result } = renderHook(() => useReturnSelection(items, []));

    act(() => result.current.handleToggleItem("burger", 2, false));
    act(() => result.current.handleQtyChange("burger", 1, 2, true));

    expect(returnQty(result, "cheese")).toBeUndefined();
  });
});

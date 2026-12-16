import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { emptyProductForm } from "@/components/products/add-product-form-state";
import { AUTOFILL_FLASH_MS, useProductAutofill } from "@/components/products/use-product-autofill";

describe("autofill field highlight", () => {
  let strength: HTMLInputElement;

  beforeEach(() => {
    vi.useFakeTimers();
    strength = document.createElement("input");
    strength.id = "strength";
    document.body.appendChild(strength);
  });

  afterEach(() => {
    vi.useRealTimers();
    strength.remove();
  });

  const render = () => renderHook(() => useProductAutofill(emptyProductForm(undefined, "pharmacy"), () => {}, true));

  it("keeps the full highlight after a second fill re-flashes the same field", () => {
    const { result } = render();
    act(() => void result.current.replace([["strength", "500 mg"]], { title: "first" }));
    act(() => void vi.advanceTimersByTime(AUTOFILL_FLASH_MS - 200));
    act(() => void result.current.replace([["strength", "250 mg"]], { title: "second" }));

    act(() => void vi.advanceTimersByTime(400));
    expect(strength.classList.contains("autofill-flash")).toBe(true);
    act(() => void vi.advanceTimersByTime(AUTOFILL_FLASH_MS));
    expect(strength.classList.contains("autofill-flash")).toBe(false);
  });

  it("clears the highlight and its timer when the form unmounts", () => {
    const { result, unmount } = render();
    act(() => void result.current.replace([["strength", "500 mg"]], { title: "fill" }));
    unmount();
    expect(strength.classList.contains("autofill-flash")).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
});

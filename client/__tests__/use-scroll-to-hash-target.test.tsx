import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useScrollToHashTarget } from "@/lib/hooks/use-scroll-to-hash-target";

const scrollIntoView = vi.fn();

function addField(tag: "input" | "p", id: string) {
  const element = document.createElement(tag);
  element.id = id;
  document.body.appendChild(element);
  return element;
}

async function flushMutations() {
  await act(async () => {
    await Promise.resolve();
  });
}

describe("useScrollToHashTarget", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    Element.prototype.scrollIntoView = scrollIntoView;
    scrollIntoView.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = "";
    window.history.replaceState(null, "", "/");
  });

  it("waits for a field that renders late, then scrolls to it, focuses it and highlights it for about two seconds", async () => {
    window.history.replaceState(null, "", "/settings/business-info#store-name");
    renderHook(() => useScrollToHashTarget());
    expect(scrollIntoView).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(500);
    });
    const input = addField("input", "store-name");
    await flushMutations();

    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(input);
    expect(input.classList.contains("ring-2")).toBe(true);

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(input.classList.contains("ring-2")).toBe(false);
  });

  it("highlights a non-input target such as the logo area without focusing it", () => {
    window.history.replaceState(null, "", "/settings/business-info#business-logo");
    const logo = addField("p", "business-logo");

    renderHook(() => useScrollToHashTarget());

    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(document.activeElement).not.toBe(logo);
    expect(logo.classList.contains("ring-2")).toBe(true);
  });

  it("does nothing when the URL has no hash", async () => {
    window.history.replaceState(null, "", "/settings/business-info");
    const input = addField("input", "store-name");

    renderHook(() => useScrollToHashTarget());
    await flushMutations();

    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(input.classList.contains("ring-2")).toBe(false);
  });

  it("stops waiting once the time limit passes, so a field that shows up much later is left alone", async () => {
    window.history.replaceState(null, "", "/settings/business-info#pcn");
    renderHook(() => useScrollToHashTarget());

    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    addField("input", "pcn");
    await flushMutations();

    expect(scrollIntoView).not.toHaveBeenCalled();
  });
});

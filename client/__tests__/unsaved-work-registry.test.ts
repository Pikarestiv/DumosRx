import { describe, it, expect, afterEach } from "vitest";
import { renderHook } from "@testing-library/react";
import { hasUnsavedWork, registerUnsavedWork } from "@/lib/utils/reload-guard";
import { useUnsavedWork } from "@/lib/hooks/use-unsaved-work";
import { useUnsavedEdit } from "@/lib/hooks/use-unsaved-edit";

describe("unsaved work registry", () => {
  const cleanups: (() => void)[] = [];
  afterEach(() => cleanups.splice(0).forEach((fn) => fn()));

  it("reports nothing unsaved when nothing is registered", () => {
    expect(hasUnsavedWork()).toBe(false);
  });

  it("asks each screen at the moment of checking, not when it registered", () => {
    let dirty = false;
    cleanups.push(registerUnsavedWork(() => dirty));
    expect(hasUnsavedWork()).toBe(false);

    dirty = true;
    expect(hasUnsavedWork()).toBe(true);
  });

  it("forgets a screen once it unregisters", () => {
    registerUnsavedWork(() => true)();
    expect(hasUnsavedWork()).toBe(false);
  });

  it("follows a component's unsaved flag and clears on unmount", () => {
    const { rerender, unmount } = renderHook(({ active }) => useUnsavedWork(active), {
      initialProps: { active: false },
    });
    expect(hasUnsavedWork()).toBe(false);

    rerender({ active: true });
    expect(hasUnsavedWork()).toBe(true);

    unmount();
    expect(hasUnsavedWork()).toBe(false);
  });

  it("counts an unsaved catalog edit that the leave-page guard already tracks", () => {
    const { unmount } = renderHook(() => useUnsavedEdit(true));
    expect(hasUnsavedWork()).toBe(true);
    unmount();
    expect(hasUnsavedWork()).toBe(false);
  });
});

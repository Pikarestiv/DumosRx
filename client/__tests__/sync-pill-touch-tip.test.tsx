import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { deriveSyncHeadline } from "@/lib/utils/sync-headline";
import type { SyncSummaryState } from "@/lib/hooks/use-sync-summary";
import { SyncPill } from "@/components/dashboard/sync-pill";

vi.mock("@/lib/context/auth-context", () => ({
  useAuth: () => ({ user: { id: "u1", role: "store_owner" }, permissionGroup: null }),
}));

function summary(): SyncSummaryState {
  return {
    headline: deriveSyncHeadline({
      impersonating: false, linked: true, sessionEnded: false, stuckCards: 0, stuckChanges: 0, online: true,
      syncing: false, progress: null, lastAttemptFailed: false, visible: 0, queued: 0, nextSyncAt: null, formatTime: () => "",
    }),
    planRefusal: null,
    cards: [],
    online: true,
    syncing: false,
    visible: 0,
    stuckChanges: 0,
    lastSentAt: null,
    lastReceivedAt: null,
    refetch: () => {},
  };
}

describe("Sidebar sync pill tip on touch screens", () => {
  const onSyncNow = vi.fn();
  const s = summary();

  beforeEach(() => {
    vi.useFakeTimers();
    onSyncNow.mockReset();
    render(<SyncPill summary={s} collapsed={false} isImpersonating={false} isSyncInProgress={false} lastSync={null} onSyncNow={onSyncNow} />);
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  const info = () => screen.getByRole("button", { name: "Sync details" });
  const pill = () => screen.getByTestId("sync-now-button");
  const tip = () => screen.queryByRole("dialog");
  const tap = (el: HTMLElement) => {
    fireEvent.pointerEnter(el, { pointerType: "touch" });
    fireEvent.pointerDown(el, { pointerType: "touch", button: 0, clientX: 5, clientY: 5 });
    fireEvent.pointerUp(el, { pointerType: "touch" });
    fireEvent.pointerLeave(el, { pointerType: "touch" });
    fireEvent.click(el);
  };

  it("keeps the tip open after tapping the info icon, with the same text the hover shows", () => {
    tap(info());
    act(() => { vi.advanceTimersByTime(2000); });
    expect(tip()).not.toBeNull();
    expect(tip()?.textContent).toContain(s.headline.title);
    expect(tip()?.textContent).toContain(s.headline.sentence);
    expect(info().getAttribute("aria-expanded")).toBe("true");
  });

  it("closes the tip when the info icon is tapped again", () => {
    tap(info());
    act(() => { vi.advanceTimersByTime(200); });
    tap(info());
    act(() => { vi.advanceTimersByTime(200); });
    expect(tip()).toBeNull();
  });

  it("closes the tip on Escape", () => {
    tap(info());
    act(() => { vi.advanceTimersByTime(200); });
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    expect(tip()).toBeNull();
  });

  it("opens the same persistent tip on a press and hold of the pill, without syncing", () => {
    const el = pill();
    fireEvent.pointerEnter(el, { pointerType: "touch" });
    fireEvent.pointerDown(el, { pointerType: "touch", button: 0, clientX: 5, clientY: 5 });
    act(() => { vi.advanceTimersByTime(500); });
    fireEvent.pointerUp(el, { pointerType: "touch" });
    fireEvent.pointerLeave(el, { pointerType: "touch" });
    fireEvent.click(el);
    act(() => { vi.advanceTimersByTime(2000); });
    expect(tip()?.textContent).toContain(s.headline.sentence);
    expect(onSyncNow).not.toHaveBeenCalled();
  });

  it("still syncs on a normal tap of the pill and shows no tip", () => {
    tap(pill());
    act(() => { vi.advanceTimersByTime(2000); });
    expect(onSyncNow).toHaveBeenCalledTimes(1);
    expect(tip()).toBeNull();
  });

  it("keeps the 1000ms hover tip for a mouse, closing when the pointer leaves", () => {
    const el = pill();
    fireEvent.pointerEnter(el, { pointerType: "mouse" });
    act(() => { vi.advanceTimersByTime(999); });
    expect(tip()).toBeNull();
    act(() => { vi.advanceTimersByTime(1); });
    expect(tip()).not.toBeNull();
    fireEvent.pointerLeave(el, { pointerType: "mouse" });
    act(() => { vi.advanceTimersByTime(200); });
    expect(tip()).toBeNull();
  });
});

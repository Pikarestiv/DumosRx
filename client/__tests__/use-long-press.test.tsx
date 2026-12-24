import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LONG_PRESSABLE_CLASS, useLongPress } from "@/hooks/use-long-press";

function Pressable({ onLongPress, onClick }: { onLongPress: () => void; onClick: () => void }) {
  const press = useLongPress(onLongPress);
  return <button type="button" onClick={onClick} className={LONG_PRESSABLE_CLASS} {...press}>Sync</button>;
}

const down = (el: HTMLElement, init: Partial<PointerEventInit> = {}) =>
  fireEvent.pointerDown(el, { pointerType: "touch", button: 0, clientX: 10, clientY: 10, ...init });

describe("useLongPress", () => {
  const onLongPress = vi.fn();
  const onClick = vi.fn();
  let button: HTMLElement;

  beforeEach(() => {
    vi.useFakeTimers();
    onLongPress.mockReset();
    onClick.mockReset();
    render(<Pressable onLongPress={onLongPress} onClick={onClick} />);
    button = screen.getByRole("button", { name: "Sync" });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("fires after holding for 500ms and swallows the click that follows the release", () => {
    down(button);
    act(() => { vi.advanceTimersByTime(499); });
    expect(onLongPress).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1); });
    expect(onLongPress).toHaveBeenCalledTimes(1);
    fireEvent.pointerUp(button, { pointerType: "touch" });
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("keeps a normal tap as a click and never fires the long press", () => {
    down(button);
    act(() => { vi.advanceTimersByTime(200); });
    fireEvent.pointerUp(button, { pointerType: "touch" });
    fireEvent.click(button);
    act(() => { vi.advanceTimersByTime(1000); });
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onLongPress).not.toHaveBeenCalled();
  });

  it("lets the next click through after a long press was swallowed", () => {
    down(button);
    act(() => { vi.advanceTimersByTime(500); });
    fireEvent.pointerUp(button, { pointerType: "touch" });
    fireEvent.click(button);
    down(button, { pointerType: "mouse" });
    fireEvent.pointerUp(button, { pointerType: "mouse" });
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("cancels when the finger moves more than a few pixels, as in a scroll", () => {
    down(button);
    fireEvent.pointerMove(button, { pointerType: "touch", clientX: 10, clientY: 30 });
    act(() => { vi.advanceTimersByTime(800); });
    expect(onLongPress).not.toHaveBeenCalled();
  });

  it("tolerates a small wobble while holding", () => {
    down(button);
    fireEvent.pointerMove(button, { pointerType: "touch", clientX: 13, clientY: 12 });
    act(() => { vi.advanceTimersByTime(500); });
    expect(onLongPress).toHaveBeenCalledTimes(1);
  });

  it("cancels when the pointer is cancelled or leaves", () => {
    down(button);
    fireEvent.pointerCancel(button, { pointerType: "touch" });
    act(() => { vi.advanceTimersByTime(800); });
    down(button, { pointerType: "pen" });
    fireEvent.pointerLeave(button, { pointerType: "pen" });
    act(() => { vi.advanceTimersByTime(800); });
    expect(onLongPress).not.toHaveBeenCalled();
  });

  it("works with a mouse held down, but ignores a right-button press", () => {
    down(button, { pointerType: "mouse", button: 2 });
    act(() => { vi.advanceTimersByTime(800); });
    expect(onLongPress).not.toHaveBeenCalled();
    down(button, { pointerType: "mouse" });
    act(() => { vi.advanceTimersByTime(500); });
    expect(onLongPress).toHaveBeenCalledTimes(1);
  });

  it("blocks the context menu while a press is held, and leaves it alone otherwise", () => {
    expect(fireEvent.contextMenu(button)).toBe(true);
    down(button);
    expect(fireEvent.contextMenu(button)).toBe(false);
  });
});

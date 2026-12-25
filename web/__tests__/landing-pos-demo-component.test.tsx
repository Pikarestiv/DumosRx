import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { PosDemo } from "@/components/landing/pos-demo";
import { SEND_DELAY_MS, SLIDE_OUT_MS } from "@/hooks/use-pos-demo";

const setReducedMotion = (reduce: boolean) => {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: reduce && query.includes("reduce"),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
};

beforeEach(() => {
  vi.useFakeTimers();
  setReducedMotion(false);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("hero demo on the page", () => {
  it("rings up a sale offline, then sends everything when the network comes back", () => {
    render(<PosDemo />);

    fireEvent.click(screen.getByRole("button", { name: /Blood tonic 300ml/ }));
    fireEvent.click(screen.getByRole("button", { name: "Charge ₦3,950" }));
    expect(screen.getByText("Sale saved, no network needed")).toBeInTheDocument();
    expect(screen.getByText("3 sales are safe on this device. They back up when the network returns.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Charge ₦0" })).toBeDisabled();

    fireEvent.click(screen.getByRole("switch"));
    expect(screen.getByRole("switch")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByText("Sending 3 sales")).toBeInTheDocument();

    act(() => { vi.advanceTimersByTime(SEND_DELAY_MS); });
    expect(screen.getByText("Sending 3 sales")).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(SLIDE_OUT_MS); });
    expect(screen.getByText("Up to date")).toBeInTheDocument();
    expect(screen.queryByText("Saved here", { exact: false })).not.toBeInTheDocument();
  });

  it("skips the slide-away step when the visitor asks for reduced motion", () => {
    setReducedMotion(true);
    render(<PosDemo />);

    fireEvent.click(screen.getByRole("switch"));
    act(() => { vi.advanceTimersByTime(SEND_DELAY_MS); });

    expect(screen.getByText("Up to date")).toBeInTheDocument();
  });

  it("keeps the sales waiting if the network goes off again before they are sent", () => {
    render(<PosDemo />);

    fireEvent.click(screen.getByRole("switch"));
    fireEvent.click(screen.getByRole("switch"));
    act(() => { vi.advanceTimersByTime(SEND_DELAY_MS + SLIDE_OUT_MS); });

    expect(screen.getByText("Waiting for internet")).toBeInTheDocument();
    expect(screen.getAllByText("Saved here", { exact: false })).toHaveLength(2);
  });
});

import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ScrollEndSpacer } from "@/components/dashboard/scroll-end-spacer";

function mainWith(dimensions: { scrollHeight: number; clientHeight: number; offsetTop: number }) {
  const main = document.createElement("main");
  for (const [key, value] of Object.entries(dimensions)) {
    Object.defineProperty(main, key, { configurable: true, value });
  }
  return { current: main };
}

describe("ScrollEndSpacer", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => { cb(0); return 1; });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("sits after content that overflows the bounded main so the bottom gap survives scrolling", async () => {
    render(<ScrollEndSpacer mainRef={mainWith({ scrollHeight: 982, clientHeight: 410, offsetTop: 0 })} />);

    expect((await screen.findByTestId("scroll-end-spacer")).style.top).toBe("982px");
  });

  it("renders nothing when the page fits or scrolls internally", async () => {
    render(<ScrollEndSpacer mainRef={mainWith({ scrollHeight: 410, clientHeight: 410, offsetTop: 0 })} />);
    await act(async () => {});

    expect(screen.queryByTestId("scroll-end-spacer")).toBeNull();
  });
});

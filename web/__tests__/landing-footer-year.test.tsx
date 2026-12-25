import { describe, it, expect, vi, afterEach } from "vitest";
import { act } from "react";
import { renderToString } from "react-dom/server";
import { hydrateRoot } from "react-dom/client";
import { render, screen } from "@testing-library/react";
import { CurrentYear } from "@/components/landing/current-year";
import { LandingFooter } from "@/components/landing/landing-footer";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("landing footer year", () => {
  it("serves the build year, then shows the visitor's current year without a hydration warning", async () => {
    const html = renderToString(<CurrentYear fallback={2026} />);
    expect(html).toBe("2026");

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2031-03-01T12:00:00Z"));
    const container = document.createElement("p");
    container.innerHTML = html;
    document.body.appendChild(container);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});

    await act(async () => {
      hydrateRoot(container, <CurrentYear fallback={2026} />);
    });

    expect(container.textContent).toBe("2031");
    expect(errors).not.toHaveBeenCalled();
    container.remove();
  });

  it("puts the current year in the footer", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2031-03-01T12:00:00Z"));
    render(<LandingFooter />);

    expect(screen.getByText("© 2031 DumosRx")).toBeInTheDocument();
  });
});

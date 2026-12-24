import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

const mediaState = { isDesktop: false };

vi.mock("@/hooks/use-media-query", () => ({
  useMediaQuery: () => mediaState.isDesktop,
}));

import { ReportTableView } from "@/components/reports/report-table-view";

const sampleRows = [
  { Customer: "Adaeze", Phone: "+234 802", Loyalty: 173 },
  { Customer: "Bello", Phone: "+234 805", Loyalty: 10 },
];

describe("ReportTableView responsive rendering", () => {
  beforeEach(() => {
    mediaState.isDesktop = false;
  });

  it("renders cards without a horizontally scrolling table on mobile (< 1024px) and supports row drill-down", () => {
    const onRowClick = vi.fn();
    render(
      <ReportTableView
        rows={sampleRows}
        headers={["Customer", "Phone", "Loyalty"]}
        onRowClick={onRowClick}
      />,
    );

    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByLabelText("Sort report rows")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Adaeze/i }));
    expect(onRowClick).toHaveBeenCalledWith(sampleRows[0]);
  });

  it("renders the desktop grid table at 1024px and wider", () => {
    mediaState.isDesktop = true;
    render(
      <ReportTableView
        rows={sampleRows}
        headers={["Customer", "Phone", "Loyalty"]}
      />,
    );

    expect(screen.getByRole("table", { name: "Report rows" })).toBeTruthy();
  });

  it("clamps a wide column on an inner block, not on the padded cell, so no third line peeks into the padding", () => {
    mediaState.isDesktop = true;
    const items = "SADIA VITAMIN C SERUM – 30ML ×1, VASELINE GLUTA-HYA ×1, DEWY RADIANCE – 200ML ×1";
    render(<ReportTableView rows={[{ Items: items, Customer: "Walk-in" }]} headers={["Items", "Customer"]} wideColumns={["Items"]} />);

    const cell = screen.getAllByRole("cell").find((c) => c.textContent === items)!;
    expect(cell.className).not.toMatch(/line-clamp/);
    expect(cell.getAttribute("title")).toBe(items);
    const clamped = cell.firstElementChild as HTMLElement;
    expect(clamped.tagName).toBe("DIV");
    expect(clamped.className).toMatch(/\bline-clamp-2\b/);
    expect(clamped.className).toMatch(/\boverflow-hidden\b/);
    expect(clamped.className).not.toMatch(/\bp[xy]?-\d/);
  });
});

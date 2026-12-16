import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { InsightCard, InsightEmpty, ReportLink } from "@/components/analytics/kpi-row";

describe("InsightCard footer", () => {
  it("keeps the report link in the card's footer after the content, empty or not", () => {
    const { container, rerender } = render(
      <InsightCard title="Expiring soon" footer={<ReportLink href="/r">Near-expiry report</ReportLink>}>
        <InsightEmpty>Nothing expires soon.</InsightEmpty>
      </InsightCard>,
    );
    const card = container.querySelector("section");
    expect(card?.lastElementChild?.tagName).toBe("FOOTER");
    expect(screen.getByRole("link", { name: "Near-expiry report" }).closest("footer")).toBeTruthy();

    rerender(
      <InsightCard title="Expiring soon" footer={<ReportLink href="/r">Near-expiry report</ReportLink>}>
        <ul><li>Amoxil</li></ul>
      </InsightCard>,
    );
    expect(container.querySelector("section")?.lastElementChild?.tagName).toBe("FOOTER");
  });
});

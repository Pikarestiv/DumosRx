import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { Tabs } from "@/components/ui/tabs";
import { AnalyticsTabNav } from "@/components/analytics/analytics-tab-nav";

const renderNav = (showBranches?: boolean) =>
  render(
    <Tabs value="sales">
      <AnalyticsTabNav canViewFinancialReports showBranches={showBranches} />
    </Tabs>,
  );

describe("AnalyticsTabNav Branches sub-tab", () => {
  it("offers Branches only when the page passes the branch report", () => {
    renderNav(true);
    expect(screen.getByRole("tab", { name: "Branches" })).toBeTruthy();
  });

  it("leaves Branches out by default", () => {
    renderNav();
    expect(screen.queryByRole("tab", { name: "Branches" })).toBeNull();
  });
});

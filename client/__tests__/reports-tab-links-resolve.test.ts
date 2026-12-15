import { describe, it, expect } from "vitest";
import { resolveReportsTab } from "@/app/(dashboard)/reports/resolve-reports-tab";
import { DID_YOU_KNOW_TIPS } from "@/lib/constants/did-you-know-tips";
import { HELP_TOPICS } from "@/lib/assistant/help-catalog";

const reportLinks = [
  ...DID_YOU_KNOW_TIPS.map((tip) => tip.href),
  ...HELP_TOPICS.map((topic) => topic.href),
].filter((href): href is string => typeof href === "string" && href.startsWith("/reports?"));

describe("in-app links into Reports", () => {
  it("finds the links it checks", () => {
    expect(reportLinks.length).toBeGreaterThan(0);
  });

  it.each(reportLinks)("%s opens the tab it names for a user who may see it", (href) => {
    const tab = new URLSearchParams(href.split("?")[1]).get("tab");
    expect(tab).toBeTruthy();
    expect(resolveReportsTab(tab ?? "", true, "reports", true)).toBe(tab);
  });

  it("sends the retired Branches tab to Analytics for a user who may see it", () => {
    expect(resolveReportsTab("branches", false, "daily_close", true)).toBe("analytics");
    expect(resolveReportsTab("branches", true, "reports", false)).toBe("reports");
  });
});

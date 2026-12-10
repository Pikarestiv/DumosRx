import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { SettingsMobileMenu } from "@/components/settings/settings-mobile-menu";

describe("SettingsMobileMenu", () => {
  it("renders Danger zone in red text, not as a red-filled button", () => {
    render(<SettingsMobileMenu isAdmin />);

    const link = screen.getByRole("link", { name: /danger zone/i });
    expect(link.querySelector(".text-destructive")).not.toBeNull();
    expect(link.className).not.toContain("bg-destructive");
  });

  it("groups pages under Account, This branch and This device, with Danger zone last", () => {
    render(<SettingsMobileMenu isAdmin />);
    const links = screen.getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(links.indexOf("/settings/my-profile")).toBeLessThan(links.indexOf("/settings/business-info"));
    expect(links.indexOf("/settings/categories")).toBeLessThan(links.indexOf("/settings/appearance"));
    expect(links.at(-1)).toBe("/settings/danger-zone");
    expect(screen.getByText("This branch")).toBeTruthy();
    expect(screen.getByText("This device")).toBeTruthy();
  });
});

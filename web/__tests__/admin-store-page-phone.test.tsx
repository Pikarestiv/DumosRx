import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { resetStores } from "./helpers/admin-stores";
import { detail, detailStore, renderStorePage } from "./helpers/admin-store-detail";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("./helpers/nav-mock")).navigationMock());

const overview = {
  timezone: "Africa/Lagos",
  as_of: null,
  today: { count: 1 },
  last_30: { count: 2 },
  all_time: { count: 3, first_sale_at: null },
  daily: [{ date: "2026-12-24", count: 1 }],
  monthly: [{ month: "2026-12", count: 3 }],
  count_change_pct: null,
};

const cardTitles = () => screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent);

describe("Store page on a phone", () => {
  let scrolled: Element[] = [];

  beforeEach(() => {
    Element.prototype.hasPointerCapture = Element.prototype.hasPointerCapture || (() => false);
    scrolled = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    resetStores();
    detail.staff = [];
  });

  it("stacks the Overview cards in the phone order: chart, Plan, People, In the store", async () => {
    renderStorePage(detailStore({ overview }));
    await screen.findByRole("heading", { name: "In the store" });

    expect(cardTitles()).toEqual(["Sales a day", "Plan", "People", "In the store"]);
  });

  it("stacks the Details cards in the phone order and keeps the chosen tab scrolled into view", async () => {
    const user = userEvent.setup();
    renderStorePage();
    const tab = await screen.findByRole("tab", { name: "Details" });
    await user.click(tab);
    await screen.findByRole("heading", { name: "Status" });

    expect(cardTitles()).toEqual(["Store details", "How customers pay", "Owner", "Looked after by", "Status"]);
    expect(scrolled.at(-1)).toBe(screen.getByRole("tab", { name: "Details" }));
  });

  it("gives the ⋮ sheet trigger a 44px target and opens the actions as a bottom sheet", async () => {
    const user = userEvent.setup();
    renderStorePage();
    const header = (await screen.findByRole("heading", { level: 1 })).closest("header") as HTMLElement;
    const sheetTrigger = within(header).getByRole("button", { name: "Actions for Zobia Pharmacy" });

    expect(sheetTrigger).toHaveClass("h-11", "w-11");
    await user.click(sheetTrigger);

    expect(await screen.findByRole("dialog")).toHaveClass("max-sm:bottom-0", "max-sm:rounded-t-3xl");
  });
  it("stacks the Storefront cards with Open and Copy link side by side, and keeps unsaved edits across tabs", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    const user = userEvent.setup();
    renderStorePage(detailStore({ storefront: { online_store_enabled: true, store_slug: "zobia", pending_rebuild: false, dirty_since: null } }));
    await user.click(await screen.findByRole("tab", { name: "Storefront" }));
    await screen.findByRole("heading", { name: "Other settings" });

    expect(cardTitles()).toEqual(["Online store", "Look", "Pickup and delivery", "Paying by transfer", "Other settings", "Preview"]);
    expect(screen.getByTitle("Storefront preview").closest("aside")).toHaveClass("hidden", "lg:block");
    expect(screen.getByRole("link", { name: "Open" }).parentElement).toHaveClass("grid", "grid-cols-2");

    await user.type(screen.getByLabelText("Tagline"), "Open late");
    await user.click(screen.getByRole("tab", { name: "Overview" }));
    await user.click(screen.getByRole("tab", { name: "Storefront" }));

    expect(screen.getByLabelText("Tagline")).toHaveValue("Open late");
  });
});

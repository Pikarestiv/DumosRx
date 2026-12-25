import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { asAdmin, nav, resetStores } from "./helpers/admin-stores";
import { detail, detailStore, renderStorePage } from "./helpers/admin-store-detail";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("./helpers/nav-mock")).navigationMock());

const heading = () => screen.findByRole("heading", { level: 1, name: "Zobia Pharmacy" });
const header = async () => (await heading()).closest("header") as HTMLElement;

describe("Store page header", () => {
  beforeEach(() => {
    Element.prototype.hasPointerCapture = Element.prototype.hasPointerCapture || (() => false);
    Element.prototype.scrollIntoView = () => {};
    resetStores();
    detail.staff = [];
  });

  it("names the town, owner and phone and says since when, without the old number tiles", async () => {
    renderStorePage();
    const top = await header();

    expect(within(top).getByText(/Owerri · Ifeanyi Zobia, 0800 000 0011/)).toBeInTheDocument();
    expect(within(top).getByText("With us since 03/10/2026")).toBeInTheDocument();
    expect(within(top).getByRole("link", { name: /Stores/ })).toHaveAttribute("href", "/admin/stores");
    expect(screen.queryByText("Total Stock Value")).not.toBeInTheDocument();
  });

  it("leaves out missing parts instead of showing a dash", async () => {
    renderStorePage(detailStore({ location: null, owner: null }));
    const top = await header();

    expect(within(top).getByText("With us since 03/10/2026")).toBeInTheDocument();
    expect(within(top).queryByText(/—/)).not.toBeInTheDocument();
  });

  it("links WhatsApp owner to the international number and hides it without one", async () => {
    const { unmount } = renderStorePage();
    expect(within(await header()).getByRole("link", { name: "WhatsApp owner" })).toHaveAttribute("href", "https://wa.me/2348000000011");
    unmount();

    renderStorePage(detailStore({ owner_whatsapp: null }));
    expect(within(await header()).queryByRole("link", { name: "WhatsApp owner" })).not.toBeInTheDocument();
  });

  it("offers Use as this store only with impersonate_store, and never on an archived or suspended store", async () => {
    const first = renderStorePage();
    expect(within(await header()).getByRole("button", { name: "Use as this store" })).toBeInTheDocument();
    first.unmount();

    asAdmin("platform_admin", ["view_platform_data"]);
    const second = renderStorePage();
    expect(within(await header()).queryByRole("button", { name: "Use as this store" })).not.toBeInTheDocument();
    second.unmount();

    asAdmin("super_admin");
    const third = renderStorePage(detailStore({ is_archived: true, archived_at: "Dec 03, 2026" }));
    expect(within(await header()).queryByRole("button", { name: "Use as this store" })).not.toBeInTheDocument();
    third.unmount();

    renderStorePage(detailStore({ status: "Suspended" }));
    expect(within(await header()).queryByRole("button", { name: "Use as this store" })).not.toBeInTheDocument();
  });

  it("names the Use as this store button with its visible words on every width", async () => {
    renderStorePage();
    const button = within(await header()).getByRole("button", { name: "Use as this store" });

    expect(button).not.toHaveAttribute("aria-label");
    expect(button.textContent).toBe("Use as this store");
  });

  it("asks before using the app as the store", async () => {
    const user = userEvent.setup();
    renderStorePage();
    await user.click(within(await header()).getByRole("button", { name: "Use as this store" }));

    expect(await screen.findByRole("dialog", { name: "Use the app as Zobia Pharmacy?" })).toBeInTheDocument();
  });

  it("shows Suspended over the computed status, plus Test store and Archived chips", async () => {
    renderStorePage(detailStore({ status: "Suspended", is_demo: true, is_archived: true, archived_at: "Dec 03, 2026" }));
    const top = await header();

    expect(within(top).getByText("Suspended")).toBeInTheDocument();
    expect(within(top).queryByText("Selling")).not.toBeInTheDocument();
    expect(within(top).getByText("Test store")).toBeInTheDocument();
    expect(within(top).getByText("Archived 03/12/2026")).toBeInTheDocument();
  });

  it("says Not checked yet when an older server sends no operating status", async () => {
    renderStorePage(detailStore({ operating_status: undefined }));
    expect(within(await header()).getByText("Not checked yet")).toBeInTheDocument();
  });

  it("keeps Archive and Delete out of More, which ends with Billing history and Activity log", async () => {
    const user = userEvent.setup();
    renderStorePage();
    await user.click(within(await header()).getByRole("button", { name: "More" }));
    const menu = await screen.findByRole("menu");
    const names = within(menu).getAllByRole("menuitem").map((item) => item.textContent?.trim());

    expect(names).toEqual(["Help them sign in", "Change plan", "Mark as test store", "Suspend", "Billing history", "Activity log"]);
  });

  it("gives an archived store's More only Billing history, Activity log and Bring back", async () => {
    const user = userEvent.setup();
    renderStorePage(detailStore({ is_archived: true, archived_at: "Dec 03, 2026" }));
    await user.click(within(await header()).getByRole("button", { name: "More" }));
    const names = within(await screen.findByRole("menu")).getAllByRole("menuitem").map((item) => item.textContent?.trim());

    expect(names).toEqual(["Billing history", "Activity log", "Bring back"]);
  });

  it("opens the same store items in the phone sheet, without Open store", async () => {
    const user = userEvent.setup();
    renderStorePage();
    await user.click(within(await header()).getByRole("button", { name: "Actions for Zobia Pharmacy" }));
    const sheet = within(await screen.findByRole("dialog")).getByRole("navigation", { name: "Actions for Zobia Pharmacy" });

    expect(within(sheet).queryByText("Open store")).not.toBeInTheDocument();
    expect(within(sheet).queryByText("Delete")).not.toBeInTheDocument();
    expect(within(sheet).getByText("Activity log")).toBeInTheDocument();
  });

  it("opens Change plan from More in the page's one dialog host", async () => {
    const user = userEvent.setup();
    renderStorePage();
    await user.click(within(await header()).getByRole("button", { name: "More" }));
    await user.click(await screen.findByRole("menuitem", { name: "Change plan" }));

    expect(await screen.findAllByRole("dialog")).toHaveLength(1);
    expect(nav.url).toBe("id=st-1");
  });
});

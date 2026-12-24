import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { asAdmin, fullMeta, lastListQuery, nav, renderStores, request, resetStores, state, storeListUrls } from "./helpers/admin-stores";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("./helpers/nav-mock")).navigationMock());

const chooseOption = async (combobox: string, option: string | RegExp) => {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("combobox", { name: combobox }));
  await user.click(await screen.findByRole("option", { name: option }));
};

describe("Stores list header, tabs and toolbar", () => {
  beforeEach(() => {
    Element.prototype.hasPointerCapture = Element.prototype.hasPointerCapture || (() => false);
    Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || (() => {});
    resetStores();
  });

  it("titles the page Stores and counts stores and owners", async () => {
    renderStores();
    expect(await screen.findByRole("heading", { level: 1, name: "Stores" })).toBeInTheDocument();
    expect(await screen.findByText("10 stores with 9 owners. Test stores are left out of every total.")).toBeInTheDocument();
  });

  it("asks the server for the All tab sorted needs you first by default", async () => {
    renderStores();
    await waitFor(() => expect(storeListUrls().length).toBeGreaterThan(0));
    expect(lastListQuery().get("tab")).toBe("all");
    expect(lastListQuery().get("sort")).toBe("needs_you");
    expect(lastListQuery().get("page")).toBe("1");
  });

  it("names each tab with its count", async () => {
    renderStores();
    expect(await screen.findByRole("tab", { name: "All, 10" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "Need you, 3" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "On trial, 2" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Test stores, 2" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Archived, 0" })).toBeInTheDocument();
  });

  it("switching tabs resets the page, writes the URL and refetches with the tab", async () => {
    nav.url = "page=3&status=quiet";
    renderStores();
    await waitFor(() => expect(lastListQuery().get("page")).toBe("3"));
    expect(lastListQuery().get("operating_status")).toBe("quiet");

    await userEvent.setup().click(await screen.findByRole("tab", { name: "On trial, 2" }));

    await waitFor(() => expect(nav.url).toBe("tab=trial&status=quiet"));
    await waitFor(() => expect(lastListQuery().get("tab")).toBe("trial"));
    expect(lastListQuery().get("page")).toBe("1");
    expect(screen.getByRole("tab", { name: "On trial, 2" })).toHaveAttribute("aria-selected", "true");
  });

  it("ties every tab to a panel that exists and only switches on Enter, not on arrow keys", async () => {
    renderStores();
    const all = await screen.findByRole("tab", { name: "All, 10" });
    for (const tab of screen.getAllByRole("tab")) {
      expect(document.getElementById(tab.getAttribute("aria-controls") ?? "")).not.toBeNull();
    }
    expect(within(screen.getByRole("tabpanel")).getByRole("searchbox", { name: "Search stores" })).toBeInTheDocument();
    const user = userEvent.setup();
    all.focus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Need you, 3" })).toHaveFocus();
    expect(nav.url).toBe("");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(nav.url).toBe("tab=need_you"));
  });

  it("filters by status with counts from the server and resets the page", async () => {
    nav.url = "page=2";
    renderStores();
    await chooseOption("Status", "Sync failing (1)");
    await waitFor(() => expect(nav.url).toBe("status=sync_failing"));
    await waitFor(() => expect(lastListQuery().get("operating_status")).toBe("sync_failing"));
    expect(lastListQuery().get("page")).toBe("1");
  });

  it("filters by plan and by who looks after the store", async () => {
    renderStores();
    await chooseOption("Plan", "Enterprise");
    await waitFor(() => expect(lastListQuery().get("plan")).toBe("enterprise"));
    await chooseOption("Looked after by", "Chidi Manager");
    await waitFor(() => expect(lastListQuery().get("manager")).toBe("mgr-1"));
    await chooseOption("Looked after by", "Nobody");
    await waitFor(() => expect(nav.url).toContain("manager=none"));
  });

  it("offers only the three sorts and sends name A to Z", async () => {
    renderStores();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("combobox", { name: "Sort" }));
    const options = (await screen.findAllByRole("option")).map((o) => o.textContent);
    expect(options).toEqual(["Needs you first", "Newest", "Name"]);
    await user.click(screen.getByRole("option", { name: "Name" }));
    await waitFor(() => expect(lastListQuery().get("sort")).toBe("name"));
    expect(lastListQuery().get("direction")).toBe("asc");
  });

  it("debounces the search into the URL and the request", async () => {
    renderStores();
    await userEvent.setup().type(await screen.findByRole("searchbox", { name: "Search stores" }), "0800");
    await waitFor(() => expect(nav.url).toBe("search=0800"), { timeout: 2000 });
    await waitFor(() => expect(lastListQuery().get("search")).toBe("0800"));
  });

  it("announces the result count politely", async () => {
    renderStores();
    const status = await screen.findByText("10 stores found");
    expect(status).toHaveAttribute("aria-live", "polite");
  });

  it("shows Export and Register store to a super admin, and Export sends the current filters", async () => {
    nav.url = "tab=need_you&plan=pro";
    renderStores();
    expect(await screen.findByRole("button", { name: "Register store" })).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Export" }));
    await waitFor(() => expect(request.mock.calls.some(([u]) => String(u).startsWith("admin/stores/export"))).toBe(true));
    const exportUrl = new URL(`https://x/${request.mock.calls.map(([u]) => String(u)).find((u) => u.startsWith("admin/stores/export"))}`);
    expect(exportUrl.searchParams.get("tab")).toBe("need_you");
    expect(exportUrl.searchParams.get("plan")).toBe("pro");
  });

  it("hides Export, Register store and Looked after by from a platform admin without those permissions", async () => {
    asAdmin("platform_admin", ["view_platform_data"]);
    renderStores();
    await screen.findByRole("heading", { level: 1, name: "Stores" });
    await waitFor(() => expect(storeListUrls().length).toBeGreaterThan(0));
    expect(screen.queryByRole("button", { name: "Export" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Register store" })).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Looked after by" })).not.toBeInTheDocument();
    expect(request.mock.calls.some(([u]) => String(u).startsWith("admin/account-managers"))).toBe(false);
  });

  it("shows Register store to an agent holding create_accounts", async () => {
    asAdmin("agent", ["create_accounts"]);
    renderStores();
    expect(await screen.findByRole("button", { name: "Register store" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Export" })).not.toBeInTheDocument();
  });

  it("tolerates an older server without counts", async () => {
    state.meta = { current_page: 1, last_page: 1, total: 4 };
    renderStores();
    expect(await screen.findByText("4 stores. Test stores are left out of every total.")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Need you" })).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("combobox", { name: "Status" }));
    expect(await screen.findByRole("option", { name: "Quiet" })).toBeInTheDocument();
  });

  it.each(["test", "archived", "need_you"])("keeps the fleet count in the subtitle on the %s tab", async (tab) => {
    nav.url = `tab=${tab}`;
    state.meta = fullMeta({ total: 2, owner_count: 2 });
    renderStores();
    expect(await screen.findByText("10 stores. Test stores are left out of every total.")).toBeInTheDocument();
  });

  it("says one store with one owner in the singular", async () => {
    state.meta = fullMeta({ total: 1, owner_count: 1, tab_counts: { all: 1, need_you: 0, trial: 0, test: 0, archived: 0 } });
    renderStores();
    expect(await screen.findByText("1 store with 1 owner. Test stores are left out of every total.")).toBeInTheDocument();
  });
});

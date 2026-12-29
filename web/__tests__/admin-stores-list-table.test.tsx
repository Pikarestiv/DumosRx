import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { asAdmin, fullMeta, nav, renderStores, request, resetStores, state, storeRow } from "./helpers/admin-stores";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("./helpers/nav-mock")).navigationMock());

const rowFor = async (name: string) => (await within(await screen.findByRole("table")).findByRole("link", { name })).closest("tr") as HTMLElement;

describe("Stores list table", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-24T12:00:00Z"));
    resetStores();
  });

  afterEach(() => vi.useRealTimers());

  it("has the designed columns in order for a super admin", async () => {
    renderStores();
    await rowFor("Zobia Pharmacy");
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual([
      "Store", "Owner", "Status", "Sales, 30 days", "Stock at cost", "Last sync", "Plan", "Actions",
    ]);
  });

  it("renders the store, owner, status, money, sync and plan in the row", async () => {
    renderStores();
    const row = within(await rowFor("Zobia Pharmacy"));
    expect(row.getByText("Owerri")).toBeInTheDocument();
    expect(row.getByText("Ifeanyi Zobia")).toBeInTheDocument();
    expect(row.getByText("0800 000 0011")).toBeInTheDocument();
    expect(row.getByText("Sync failing")).toBeInTheDocument();
    expect(row.getByText("₦3,214,500")).toBeInTheDocument();
    expect(row.getByText("1,248 sales")).toBeInTheDocument();
    expect(row.getByText("₦9,480,000")).toBeInTheDocument();
    expect(row.getByText("1,412 products")).toBeInTheDocument();
    expect(row.getAllByText("214 changes stuck").length).toBeGreaterThan(0);
    expect(row.getByText("Pro")).toBeInTheDocument();
    expect(row.getByText("Paid to 17/01/2027")).toBeInTheDocument();
    expect(row.queryByText("ifeanyi@example.com")).not.toBeInTheDocument();
    expect(row.queryByText("st-1")).not.toBeInTheDocument();
  });

  it("shows the last sync as a clock time with the exact date and time in a tooltip", async () => {
    renderStores();
    const row = within(await rowFor("Zobia Pharmacy"));
    const [trigger] = row.getAllByText("09:12 today");
    trigger.focus();
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Last in touch 24/12/2026 09:12");
  });

  it("labels every status chip in words, including suspended and not checked yet", async () => {
    const status = (key: string, label: string) => ({ key, label, display_label: label, needs_rank: 5, computed_at: "2026-12-24T11:00:00Z", contact_at: "2026-12-24T11:00:00Z" });
    state.rows = [
      storeRow({ id: "a", name: "A", operating_status: status("quiet", "Quiet") }),
      storeRow({ id: "b", name: "B", operating_status: status("selling", "Selling") }),
      storeRow({ id: "c", name: "C", operating_status: status("offline", "Offline") }),
      storeRow({ id: "d", name: "D", operating_status: status("setting_up", "Setting up") }),
      storeRow({ id: "e", name: "E", status: "Suspended", operating_status: { ...status("selling", "Selling"), display_label: "Suspended" } }),
      storeRow({ id: "f", name: "F", operating_status: null }),
    ];
    renderStores();
    expect(within(await rowFor("A")).getByText("Quiet")).toBeInTheDocument();
    expect(within(await rowFor("B")).getByText("Selling")).toBeInTheDocument();
    expect(within(await rowFor("C")).getByText("Offline")).toBeInTheDocument();
    expect(within(await rowFor("D")).getByText("Setting up")).toBeInTheDocument();
    expect(within(await rowFor("E")).getByText("Suspended")).toBeInTheDocument();
    expect(within(await rowFor("E")).queryByText("Selling")).not.toBeInTheDocument();
    expect(within(await rowFor("F")).getAllByText("Not checked yet").length).toBeGreaterThan(0);
  });

  it("puts per-currency totals in the table footer as separate lines, never added together", async () => {
    renderStores();
    await rowFor("Zobia Pharmacy");
    const footer = screen.getByRole("rowheader", { name: "Total for 10 stores" }).closest("tfoot") as HTMLElement;
    const text = footer.textContent ?? "";
    expect(text).toContain("₦24,273,400");
    expect(text).toContain("XAF 6,318,000");
    expect(text).toContain("₦71,870,000");
    expect(text).toContain("XAF 31,640,000");
    expect(text).not.toMatch(/30,591,400/);
    expect(text).not.toMatch(/103,510,000/);
  });

  it("formats totals exactly like the server formats the rows: same symbol, whole units", async () => {
    state.rows = [
      storeRow(),
      storeRow({ id: "st-x", name: "Quincaillerie Mbarga", currency: "XAF", sales_30d_amount: "XAF 6,318,000", stock_at_cost: "XAF 31,640,000" }),
    ];
    state.meta = fullMeta({
      totals: { store_count: 2, sales_30d_by_currency: { NGN: 200000.5, XAF: 6318000.4 }, stock_at_cost_by_currency: { NGN: 71870000.45, XAF: 31640000 } },
    });
    renderStores();
    within(await rowFor("Quincaillerie Mbarga")).getByText("XAF 6,318,000");
    const footer = within(screen.getByRole("rowheader", { name: "Total for 2 stores" }).closest("tfoot") as HTMLElement);
    expect(footer.getByText("₦200,001")).toBeInTheDocument();
    expect(footer.getByText("XAF 6,318,000")).toBeInTheDocument();
    expect(footer.getByText("₦71,870,000")).toBeInTheDocument();
    expect(footer.getByText("XAF 31,640,000")).toBeInTheDocument();
    expect(footer.queryByText(/FCFA|\.\d\d/)).not.toBeInTheDocument();
  });

  it.each(["test", "archived"])("hides the totals row on the %s tab", async (tab) => {
    nav.url = `tab=${tab}`;
    renderStores();
    await rowFor("Zobia Pharmacy");
    expect(screen.queryByText(/Total for/)).not.toBeInTheDocument();
  });

  it("hides money columns and totals from an admin the server withholds them from", async () => {
    asAdmin("platform_admin", ["view_platform_data"]);
    state.rows = [storeRow({ sales_30d_amount: undefined, stock_at_cost: undefined })];
    state.meta = fullMeta({ totals: undefined });
    renderStores();
    await rowFor("Zobia Pharmacy");
    expect(screen.queryByRole("columnheader", { name: "Sales, 30 days" })).not.toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Stock at cost" })).not.toBeInTheDocument();
    expect(screen.queryByText(/Total for/)).not.toBeInTheDocument();
  });

  it("keeps money and totals off screen for a non-super admin even if a server sent them", async () => {
    asAdmin("platform_admin", ["view_platform_data"]);
    renderStores();
    await rowFor("Zobia Pharmacy");
    expect(screen.queryByText("₦3,214,500")).not.toBeInTheDocument();
    expect(screen.queryByText(/Total for/)).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /Total for/ })).not.toBeInTheDocument();
  });

  it("does not show the previous tab's totals while the next tab loads", async () => {
    nav.url = "tab=test";
    state.meta = fullMeta({ totals: { store_count: 0, sales_30d_by_currency: {}, stock_at_cost_by_currency: {} } });
    renderStores();
    await rowFor("Zobia Pharmacy");
    let release: () => void = () => {};
    request.mockImplementation((url: string) =>
      url.startsWith("admin/stores?")
        ? new Promise((resolve) => { release = () => resolve({ data: state.rows, meta: fullMeta() } as never); })
        : Promise.resolve({ data: [] } as never),
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("tab", { name: "All, 10" }));
    await waitFor(() => expect(nav.url).toBe(""));
    expect(screen.queryByText(/Total for/)).not.toBeInTheDocument();
    release();
    expect(await screen.findByRole("rowheader", { name: "Total for 10 stores" })).toBeInTheDocument();
  });

  it("moves a page number past the end back to the last page", async () => {
    nav.url = "page=40";
    state.meta = fullMeta({ current_page: 40, last_page: 3, total: 25 });
    state.rows = [];
    renderStores();
    await waitFor(() => expect(nav.url).toBe("page=3"));
  });

  it("survives a super admin response without totals and an older row without the new fields", async () => {
    state.rows = [{ id: "old", name: "Old Store", owner: "Ada", plan: "starter", status: "Active", date: "Jan 02, 2026" } as never];
    state.meta = { current_page: 1, last_page: 1, total: 1 };
    renderStores();
    const row = within(await rowFor("Old Store"));
    expect(row.getByText("Starter")).toBeInTheDocument();
    expect(row.getAllByText("Not checked yet").length).toBeGreaterThan(0);
    expect(row.getAllByText("Not known yet")).toHaveLength(2);
    expect(screen.queryByText(/Total for/)).not.toBeInTheDocument();
  });

  it("says when no store matches", async () => {
    state.rows = [];
    state.meta = fullMeta({ total: 0 });
    renderStores();
    expect(await screen.findByText("No stores match these filters")).toBeInTheDocument();
    expect(screen.queryByText(/Total for/)).not.toBeInTheDocument();
  });

  it("shows a fixed message and Retry when loading fails, never the server's text", async () => {
    state.fail = true;
    renderStores();
    expect(await screen.findByRole("alert")).toHaveTextContent("The stores could not be loaded.");
    expect(screen.queryByText(/SQLSTATE/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });
});

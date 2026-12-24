import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { asAdmin, fullMeta, lastListQuery, nav, renderStores, resetStores, state, storeRow } from "./helpers/admin-stores";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("./helpers/nav-mock")).navigationMock());

const cardFor = async (name: string) =>
  (await within(await screen.findByRole("list", { name: "Stores" })).findByRole("link", { name })).closest("li") as HTMLElement;

describe("Stores list on a phone", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-24T12:00:00Z"));
    Element.prototype.hasPointerCapture = Element.prototype.hasPointerCapture || (() => false);
    Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || (() => {});
    resetStores();
  });

  afterEach(() => vi.useRealTimers());

  it("shows each store as a card with the same status, sync and plan lines as the row", async () => {
    state.rows = [
      storeRow(),
      storeRow({
        id: "st-2",
        name: "Halima Pharmacy",
        location: "Abuja",
        owner: "Halima Sani",
        sales_30d_amount: "₦1,865,200",
        operating_status: { key: "selling", label: "Selling", display_label: "Selling", needs_rank: 5, contact_at: "2026-12-24T11:55:00Z", computed_at: "2026-12-24T11:58:00Z" },
        subscription: { name: "pro", state: "trialing", is_trial: true, ends_at: "2026-12-26T10:00:00Z", overdue_days: null },
      }),
    ];
    renderStores();

    const zobia = within(await cardFor("Zobia Pharmacy"));
    expect(zobia.getByText("Owerri · Ifeanyi Zobia")).toBeInTheDocument();
    expect(zobia.getByText("Sync failing")).toBeInTheDocument();
    expect(zobia.getByText("Synced 09:12 today")).toBeInTheDocument();
    expect(zobia.getByText("₦3,214,500")).toBeInTheDocument();
    expect(zobia.getByText("Paid to 17/01/2027")).toBeInTheDocument();
    expect(zobia.getByRole("button", { name: /actions for zobia pharmacy/i })).toBeInTheDocument();

    const halima = within(await cardFor("Halima Pharmacy"));
    expect(halima.getByText("Synced 5 min ago")).toBeInTheDocument();
    expect(halima.getByText("Trial ends 26/12/2026")).toBeInTheDocument();
  });

  it("says a trial past its end has ended on the card", async () => {
    state.rows = [storeRow({ subscription: { name: "starter", state: "trialing", is_trial: true, ends_at: "2026-12-20T10:00:00Z", overdue_days: null } })];
    renderStores();
    expect(within(await cardFor("Zobia Pharmacy")).getByText("Trial ended 20/12/2026")).toBeInTheDocument();
  });

  it("puts the per-currency totals above the cards, one line per currency", async () => {
    renderStores();
    const totals = within(await screen.findByRole("region", { name: "Total for 10 stores" }));
    expect(totals.getByText("₦24,273,400")).toBeInTheDocument();
    expect(totals.getByText(/6,318,000/)).toBeInTheDocument();
    expect(totals.getByText("₦71,870,000")).toBeInTheDocument();
  });

  it("leaves money off the cards and the totals block for an admin the server withholds it from", async () => {
    asAdmin("platform_admin", ["view_platform_data"]);
    state.rows = [storeRow({ sales_30d_amount: undefined, stock_at_cost: undefined })];
    state.meta = fullMeta({ totals: undefined });
    renderStores();
    const card = within(await cardFor("Zobia Pharmacy"));
    expect(card.queryByText(/in 30 days/)).not.toBeInTheDocument();
    expect(card.getByText("Paid to 17/01/2027")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /Total for/ })).not.toBeInTheDocument();
  });

  it("hides the totals block on the Test stores tab", async () => {
    nav.url = "tab=test";
    renderStores();
    await cardFor("Zobia Pharmacy");
    expect(screen.queryByRole("region", { name: /Total for/ })).not.toBeInTheDocument();
  });

  it("applies a filter from the filter sheet and closes it", async () => {
    const user = userEvent.setup();
    renderStores();
    await user.click(await screen.findByRole("button", { name: "Filters" }));
    const sheet = within(await screen.findByRole("dialog", { name: "Filter stores" }));
    await user.click(sheet.getByRole("combobox", { name: "Status" }));
    await user.click(await screen.findByRole("option", { name: "Quiet (1)" }));
    await user.click(sheet.getByRole("button", { name: "Show stores" }));

    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Filter stores" })).not.toBeInTheDocument());
    await waitFor(() => expect(lastListQuery().get("operating_status")).toBe("quiet"));
    expect(nav.url).toBe("status=quiet");
    expect(screen.getByRole("button", { name: "Filters, 1 on" })).toBeInTheDocument();
  });

  it("gives the card's menu button a 44px touch target", async () => {
    renderStores();
    const button = within(await cardFor("Zobia Pharmacy")).getByRole("button", { name: /actions for zobia pharmacy/i });
    expect(button.className).toMatch(/\bh-11\b/);
    expect(button.className).toMatch(/\bw-11\b/);
  });

  it("labels the icon-only header buttons", async () => {
    renderStores();
    expect(await screen.findByRole("button", { name: "Export" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Register store" })).toBeInTheDocument();
  });
});

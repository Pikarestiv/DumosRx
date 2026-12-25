import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { asAdmin, nav, resetStores } from "./helpers/admin-stores";
import { detail, detailStore, renderStorePage } from "./helpers/admin-store-detail";
import type { AdminStoreOverview } from "@/lib/types/admin-store-detail";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("./helpers/nav-mock")).navigationMock());

const days = Array.from({ length: 30 }, (_, i) => ({ date: `2026-11-${String(i + 1).padStart(2, "0")}`, count: 40 }));
const months = ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"].map((month) => ({ month, count: 900 }));

const overview = (over: Partial<AdminStoreOverview> = {}): AdminStoreOverview => ({
  timezone: "Africa/Lagos",
  as_of: "2026-12-24T08:12:00+00:00",
  today: { count: 18, amount: 46400 },
  last_30: { count: 1248, amount: 3214500, average: 2576 },
  all_time: { count: 3098, amount: 7980200, first_sale_at: "2026-10-05T09:00:00" },
  stock_at_cost: 9480000,
  daily: days,
  monthly: months,
  count_change_pct: -2,
  ...over,
});

const countsOnly = () =>
  overview({ today: { count: 18 }, last_30: { count: 1248 }, all_time: { count: 3098, first_sale_at: "2026-10-05T09:00:00" }, stock_at_cost: undefined });

const numbers = () => screen.findByLabelText("Store numbers");

const stuck = { key: "sync_failing" as const, label: "Sync failing", contact_at: "2026-12-24T09:12:00+00:00", last_sale_at: null, stuck_changes: 214, computed_at: "2026-12-24T09:30:00+00:00" };

describe("Store overview: Needs you and the four numbers", () => {
  beforeEach(() => {
    Element.prototype.hasPointerCapture = Element.prototype.hasPointerCapture || (() => false);
    Element.prototype.scrollIntoView = () => {};
    resetStores();
    detail.staff = [];
  });

  it("shows the four designed numbers with amounts for a super admin", async () => {
    renderStorePage(detailStore({ overview: overview() }));
    const tiles = within(await numbers());

    expect(tiles.getByText("Sales today").nextSibling).toHaveTextContent("18");
    expect(tiles.getByText("₦46,400, as of 09:12")).toBeInTheDocument();
    expect(tiles.getByText("₦3,214,500")).toBeInTheDocument();
    expect(tiles.getByText("1,248 sales, ₦2,576 each")).toBeInTheDocument();
    expect(tiles.getByText("₦9,480,000")).toBeInTheDocument();
    expect(tiles.getByText("1,412 products")).toBeInTheDocument();
    expect(tiles.getByText("₦7,980,200")).toBeInTheDocument();
    expect(tiles.getByText("3,098 sales since 05/10/2026")).toBeInTheDocument();
  });

  it("tells the as-of time in the store's own time zone", async () => {
    renderStorePage(detailStore({ overview: overview({ as_of: "2026-12-24T08:12:00+00:00", timezone: "Africa/Lagos" }) }));

    expect(within(await numbers()).getByText("₦46,400, as of 09:12")).toBeInTheDocument();
  });

  it("shows counts without any amount when the server leaves the money out", async () => {
    asAdmin("platform_admin", ["view_platform_data"]);
    renderStorePage(detailStore({ overview: countsOnly() }));
    const tiles = await numbers();

    expect(within(tiles).getByText("Sales today").nextSibling).toHaveTextContent("18");
    expect(within(tiles).getByText("1,248")).toBeInTheDocument();
    expect(within(tiles).getByText("sales since 05/10/2026")).toBeInTheDocument();
    expect(within(tiles).queryByText("Stock at cost")).not.toBeInTheDocument();
    expect(tiles.textContent).not.toMatch(/₦/);
  });

  it("writes every amount in the store's own currency", async () => {
    renderStorePage(detailStore({ currency: "XAF", overview: overview() }));
    const tiles = await numbers();

    expect(within(tiles).getByText("XAF 3,214,500")).toBeInTheDocument();
    expect(within(tiles).getByText("XAF 9,480,000")).toBeInTheDocument();
    expect(tiles.textContent).not.toMatch(/₦/);
  });

  it("falls back to the legacy counts and hides Sales today for an older server", async () => {
    renderStorePage(detailStore({ overview: undefined }));
    const tiles = await numbers();

    expect(within(tiles).queryByText("Sales today")).not.toBeInTheDocument();
    expect(within(tiles).getByText("All sales so far").nextSibling).toHaveTextContent("3,098");
  });

  it("renders no Needs you card at all when nothing needs doing", async () => {
    renderStorePage(detailStore({ overview: overview() }));
    await numbers();

    expect(screen.queryByRole("heading", { name: "Needs you" })).not.toBeInTheDocument();
  });

  it("lists stuck changes and sends a health viewer to the Sync tab", async () => {
    const user = userEvent.setup();
    renderStorePage(detailStore({ overview: overview(), operating_status: stuck }));
    const card = (await screen.findByRole("heading", { name: "Needs you" })).closest("section") as HTMLElement;

    expect(within(card).getByText("214 changes stuck")).toBeInTheDocument();
    await user.click(within(card).getByRole("button", { name: "See the errors" }));
    expect(nav.url).toBe("id=st-1&tab=sync");
  });

  it("offers See the errors only with view_platform_health", async () => {
    asAdmin("platform_admin", ["view_platform_data"]);
    renderStorePage(detailStore({ overview: countsOnly(), operating_status: stuck }));
    const card = (await screen.findByRole("heading", { name: "Needs you" })).closest("section") as HTMLElement;

    expect(within(card).getByText("214 changes stuck")).toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: "See the errors" })).not.toBeInTheDocument();
  });
});

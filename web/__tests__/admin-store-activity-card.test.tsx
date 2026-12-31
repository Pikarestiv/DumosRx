import { describe, it, expect, beforeEach, vi } from "vitest";
import { screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StoreActivityCard } from "@/components/admin/stores/details/store-activity-card";
import { webApiClient } from "@/lib/api/client";
import type { StoreActivityEvent, StoreActivityPage } from "@/lib/types/admin-store-activity";
import { asAdmin } from "./helpers/admin-stores";
import { renderWithClient } from "./helpers/admin-sync-devices";

const request = vi.spyOn(webApiClient, "request");

const event = (id: string, over: Partial<StoreActivityEvent> = {}): StoreActivityEvent => ({
  id,
  type: "sales",
  kind: "sales",
  icon: "sale",
  title: "18 sales",
  detail: "Chinedu 11, Blessing 7",
  count: 18,
  start_time: "08:05",
  end_time: "09:12",
  first_at: "2026-12-24T07:05:00+00:00",
  last_at: "2026-12-24T08:12:00+00:00",
  ...over,
});

const page = (days: StoreActivityPage["days"], next_cursor: string | null = null, truncated = false): StoreActivityPage => ({
  time_zone: "Africa/Lagos",
  store_today: "2026-12-24",
  currency: "NGN",
  days,
  next_cursor,
  truncated,
});

const STRETCH = "Nothing turned up in the stretch we looked through. Show older looks further back.";

const signIn = event("signed_in:7", {
  type: "signed_in",
  kind: "people",
  icon: "person",
  title: "Chinedu Okoro signed in",
  detail: null,
  count: 1,
  start_time: "08:01",
  end_time: null,
});

const responses = new Map<string, unknown>();
const urls = () => request.mock.calls.map((call) => String(call[0]));

const render = () => renderWithClient(<StoreActivityCard storeId="st-1" storeName="Zobia Pharmacy" />);

describe("Store Activity card", () => {
  beforeEach(() => {
    request.mockReset();
    responses.clear();
    request.mockImplementation((url) =>
      responses.has(url) ? Promise.resolve(responses.get(url) as never) : Promise.reject({ response: { status: 404 } }),
    );
    asAdmin("super_admin");
  });

  it("renders each event's title with the total, its detail and its store-local times under day headers", async () => {
    responses.set(
      "admin/stores/st-1/activity",
      page([{ date: "2026-12-24", events: [event("sales:9", { total: "₦46,400", total_raw: 46400 }), signIn] }]),
    );
    render();

    expect(await screen.findByText("18 sales, ₦46,400")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Today" })).toBeInTheDocument();
    expect(screen.getByText("Chinedu 11, Blessing 7")).toBeInTheDocument();
    expect(screen.getAllByText("08:05 to 09:12")[0]).toBeInTheDocument();
    expect(screen.getByText("Chinedu Okoro signed in")).toBeInTheDocument();
    expect(screen.getAllByText("08:01")[0]).toHaveAttribute("title", expect.stringMatching(/^24\/12\/2026 /));
  });

  it("shows only counts when the server leaves the money out for a platform admin", async () => {
    asAdmin("platform_admin", ["view_platform_data"]);
    responses.set("admin/stores/st-1/activity", page([{ date: "2026-12-24", events: [event("sales:9")] }]));
    render();

    expect(await screen.findByText("18 sales")).toBeInTheDocument();
    expect(screen.queryByText(/₦/)).not.toBeInTheDocument();
  });

  it("refetches with the chosen kind and shows only that kind's first page", async () => {
    const user = userEvent.setup();
    responses.set("admin/stores/st-1/activity", page([{ date: "2026-12-24", events: [event("sales:9"), signIn] }], "c1"));
    responses.set("admin/stores/st-1/activity?kind=people", page([{ date: "2026-12-24", events: [signIn] }]));
    render();
    await screen.findByText("18 sales");

    await user.click(screen.getByRole("button", { name: "People" }));

    expect(await screen.findByRole("button", { name: "People", pressed: true })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("18 sales")).not.toBeInTheDocument());
    expect(screen.getByText("Chinedu Okoro signed in")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "All", pressed: false })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show older" })).not.toBeInTheDocument();
    expect(urls()).toContain("admin/stores/st-1/activity?kind=people");
  });

  it("appends the older page on Show older without repeating a day that spans both pages", async () => {
    const user = userEvent.setup();
    responses.set("admin/stores/st-1/activity", page([{ date: "2026-12-23", events: [event("sales:9")] }], "c1"));
    responses.set(
      "admin/stores/st-1/activity?cursor=c1",
      page([{ date: "2026-12-23", events: [signIn] }, { date: "2026-12-21", events: [event("sales:3", { title: "47 sales" })] }]),
    );
    render();
    await screen.findByText("18 sales");

    await user.click(screen.getByRole("button", { name: "Show older" }));

    expect(await screen.findByText("47 sales")).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { name: "Yesterday" })).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "Monday 21 December" })).toBeInTheDocument();
    expect(screen.getByText("18 sales")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show older" })).not.toBeInTheDocument();
  });

  it("links Raw log to the Activity Log filtered to this store", async () => {
    responses.set("admin/stores/st-1/activity", page([]));
    render();

    expect(await screen.findByRole("link", { name: "Raw log" })).toHaveAttribute(
      "href",
      "/admin/activity?store_id=st-1&store_name=Zobia%20Pharmacy",
    );
  });

  it("says nothing is recorded when the store has no activity", async () => {
    responses.set("admin/stores/st-1/activity", page([]));
    render();

    expect(await screen.findByText("Nothing recorded yet.")).toBeInTheDocument();
  });

  it("never says nothing is recorded when the server stopped looking early, and Show older carries on", async () => {
    const user = userEvent.setup();
    responses.set("admin/stores/st-1/activity", page([], "c1", true));
    responses.set("admin/stores/st-1/activity?cursor=c1", page([{ date: "2026-12-20", events: [event("sales:3", { title: "47 sales" })] }]));
    render();

    expect(await screen.findByText(STRETCH)).toBeInTheDocument();
    expect(screen.queryByText("Nothing recorded yet.")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show older" }));

    expect(await screen.findByText("47 sales")).toBeInTheDocument();
    expect(screen.queryByText(STRETCH)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show older" })).not.toBeInTheDocument();
  });

  it("says so when Show older turns up nothing new, and the next Show older keeps going", async () => {
    const user = userEvent.setup();
    responses.set("admin/stores/st-1/activity", page([{ date: "2026-12-24", events: [event("sales:9")] }], "c1"));
    responses.set("admin/stores/st-1/activity?cursor=c1", page([], "c2", true));
    responses.set("admin/stores/st-1/activity?cursor=c2", page([{ date: "2026-12-10", events: [signIn] }]));
    render();
    await screen.findByText("18 sales");

    await user.click(screen.getByRole("button", { name: "Show older" }));
    expect(await screen.findByText(STRETCH)).toBeInTheDocument();
    expect(screen.getByText("18 sales")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Show older" }));
    expect(await screen.findByText("Chinedu Okoro signed in")).toBeInTheDocument();
    expect(screen.queryByText(STRETCH)).not.toBeInTheDocument();
  });

  it("says a failed Show older out loud and lets the same button try again", async () => {
    const user = userEvent.setup();
    responses.set("admin/stores/st-1/activity", page([{ date: "2026-12-24", events: [event("sales:9")] }], "c1"));
    render();
    await screen.findByText("18 sales");

    request.mockImplementationOnce(() => Promise.reject({ response: { status: 500 }, message: "Server error" }));
    await user.click(screen.getByRole("button", { name: "Show older" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Couldn't load older activity.");
    expect(screen.getByText("18 sales")).toBeInTheDocument();
    responses.set("admin/stores/st-1/activity?cursor=c1", page([{ date: "2026-12-10", events: [signIn] }]));
    await user.click(screen.getByRole("button", { name: "Show older" }));

    expect(await screen.findByText("Chinedu Okoro signed in")).toBeInTheDocument();
    expect(screen.queryByText("Couldn't load older activity.")).not.toBeInTheDocument();
  });

  it("names the chosen kind when a filter finds nothing", async () => {
    const user = userEvent.setup();
    responses.set("admin/stores/st-1/activity", page([{ date: "2026-12-24", events: [signIn] }]));
    responses.set("admin/stores/st-1/activity?kind=sales", page([]));
    render();
    await screen.findByText("Chinedu Okoro signed in");

    await user.click(screen.getByRole("button", { name: "Sales" }));

    expect(await screen.findByText("No sales recorded yet.")).toBeInTheDocument();
  });

  it("offers a retry after a failed load and shows the events once it succeeds", async () => {
    const user = userEvent.setup();
    request.mockImplementationOnce(() => Promise.reject({ response: { status: 500 }, message: "Server error" }));
    responses.set("admin/stores/st-1/activity", page([{ date: "2026-12-24", events: [signIn] }]));
    render();

    expect(await screen.findByText("Couldn't load activity.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Retry" }));

    expect(await screen.findByText("Chinedu Okoro signed in")).toBeInTheDocument();
  });

  it("points an older server without the endpoint to the Raw log", async () => {
    render();

    expect(await screen.findByText(/needs the latest server update/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Raw log" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });

  it("puts the filters in one labelled group of pressable buttons", async () => {
    responses.set("admin/stores/st-1/activity", page([]));
    render();

    const group = await screen.findByRole("group", { name: "Show" });
    expect(within(group).getAllByRole("button").map((b) => [b.textContent, b.getAttribute("aria-pressed")])).toEqual([
      ["All", "true"],
      ["Sales", "false"],
      ["Stock", "false"],
      ["People", "false"],
    ]);
  });
});

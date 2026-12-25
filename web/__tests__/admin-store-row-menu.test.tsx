import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StoreDetailActions } from "@/components/admin/stores/details/store-detail-actions";
import type { AdminStoreDetail } from "@/lib/types/admin-store-detail";
import {
  asAdmin,
  cardMenuTrigger,
  renderStores,
  request,
  resetStores,
  state,
  storeRow,
  tableMenuTrigger,
} from "./helpers/admin-stores";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("./helpers/nav-mock")).navigationMock());

const SEVEN = ["Open store", "WhatsApp owner", "Use as this store", "Help them sign in", "Change plan", "Mark as test store", "Suspend"];

const zobia = (over = {}) => storeRow({ owner_id: "owner-1", owner_has_email: true, owner_whatsapp: "2348000000011", owner_store_count: 1, ...over });

async function openTableMenu(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await tableMenuTrigger());
  return screen.findByRole("menu");
}

const itemNames = (menu: HTMLElement) => within(menu).getAllByRole("menuitem").map((item) => item.textContent?.trim());

describe("Store row menu", () => {
  beforeEach(() => {
    Element.prototype.hasPointerCapture = Element.prototype.hasPointerCapture || (() => false);
    Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || (() => {});
    resetStores();
    state.rows = [zobia()];
  });

  it("gives a super admin exactly the seven designed items, in order, in three groups", async () => {
    const user = userEvent.setup();
    renderStores();

    const menu = await openTableMenu(user);

    expect(itemNames(menu)).toEqual(SEVEN);
    expect(within(menu).getAllByRole("separator")).toHaveLength(2);
    expect(within(menu).queryByText(/Archive|Delete|Billing|Activity/)).not.toBeInTheDocument();
  });

  it.each([
    [["impersonate_store"], ["Open store", "WhatsApp owner", "Use as this store", "Help them sign in"]],
    [["reset_user_passwords"], ["Open store", "WhatsApp owner", "Help them sign in"]],
    [["grant_trials"], ["Open store", "WhatsApp owner", "Change plan"]],
    [["manage_account_status"], ["Open store", "WhatsApp owner", "Suspend"]],
    [[], ["Open store", "WhatsApp owner"]],
  ])("shows a platform admin holding %j only the items it allows, none disabled", async (permissions, expected) => {
    const user = userEvent.setup();
    asAdmin("platform_admin", ["view_platform_data", ...permissions]);
    renderStores();

    const menu = await openTableMenu(user);

    expect(itemNames(menu)).toEqual(expected);
    within(menu).getAllByRole("menuitem").forEach((item) => expect(item).not.toHaveAttribute("aria-disabled"));
  });

  it("links WhatsApp owner to the international number and hides it without one", async () => {
    const user = userEvent.setup();
    const { unmount } = renderStores();

    const menu = await openTableMenu(user);
    expect(within(menu).getByRole("menuitem", { name: "WhatsApp owner" })).toHaveAttribute("href", "https://wa.me/2348000000011");
    unmount();

    state.rows = [zobia({ owner_whatsapp: null })];
    renderStores();
    const second = await openTableMenu(user);
    expect(itemNames(second)).not.toContain("WhatsApp owner");
  });

  it("names the opposite toggles for a test store and a suspended store", async () => {
    const user = userEvent.setup();
    state.rows = [zobia({ is_demo: true, status: "Suspended" })];
    renderStores();

    const menu = await openTableMenu(user);

    expect(itemNames(menu).slice(-2)).toEqual(["Not a test store", "Unsuspend"]);
  });

  it("marks a store as a test store through the mark-demo endpoint", async () => {
    const user = userEvent.setup();
    const list = request.getMockImplementation();
    request.mockImplementation(((url: string, options?: unknown) =>
      url.endsWith("/mark-demo") ? Promise.resolve({ message: "ok" }) : list?.(url, options as never)) as never);
    renderStores();

    await user.click(within(await openTableMenu(user)).getByRole("menuitem", { name: "Mark as test store" }));

    await waitFor(() => expect(request).toHaveBeenCalledWith("admin/stores/st-1/mark-demo", { method: "POST" }));
  });

  it("offers an archived row only Open store and Bring back", async () => {
    const user = userEvent.setup();
    state.rows = [zobia({ is_archived: true })];
    renderStores();

    expect(itemNames(await openTableMenu(user))).toEqual(["Open store", "Bring back"]);
  });

  it("asks before using the app as the store, and sends nothing on Cancel", async () => {
    const user = userEvent.setup();
    renderStores();

    await user.click(within(await openTableMenu(user)).getByRole("menuitem", { name: "Use as this store" }));
    const confirm = await screen.findByRole("dialog", { name: "Use the app as Zobia Pharmacy?" });
    await user.click(within(confirm).getByRole("button", { name: "Cancel" }));

    expect(request.mock.calls.map((c) => String(c[0]))).not.toContain("admin/stores/st-1/impersonate");
  });
});

describe("Suspend wording", () => {
  beforeEach(() => {
    resetStores();
  });

  it("says the owner is locked out of their other stores only when they have some", async () => {
    const user = userEvent.setup();
    state.rows = [zobia({ owner_store_count: 2 })];
    const { unmount } = renderStores();

    await user.click(within(await openTableMenu(user)).getByRole("menuitem", { name: "Suspend" }));
    const dialog = await screen.findByRole("dialog", { name: "Suspend Zobia Pharmacy?" });
    expect(within(dialog).getByText(/Locks the app for everyone at this store the next time each device connects\. Their data stays, and you can undo this\./)).toBeInTheDocument();
    expect(within(dialog).getByText("Ifeanyi Zobia can't sign in to their other store either.")).toBeInTheDocument();
    unmount();

    state.rows = [zobia({ owner_store_count: 1 })];
    renderStores();
    await user.click(within(await openTableMenu(user)).getByRole("menuitem", { name: "Suspend" }));
    const single = await screen.findByRole("dialog", { name: "Suspend Zobia Pharmacy?" });
    expect(within(single).queryByText(/other store/)).not.toBeInTheDocument();
  });
});

describe("Phone actions sheet", () => {
  beforeEach(() => {
    resetStores();
    state.rows = [zobia()];
  });

  it("opens the same seven items in a sheet titled with the store, and an item closes it and opens its dialog", async () => {
    const user = userEvent.setup();
    renderStores();

    await user.click(await cardMenuTrigger());
    const sheet = await screen.findByRole("dialog", { name: "Zobia Pharmacy" });
    const actions = Array.from(sheet.querySelectorAll("a, button"), (el) => el.textContent?.trim()).filter(Boolean);
    expect(actions).toEqual(SEVEN);
    expect(within(sheet).getByRole("link", { name: "WhatsApp owner" })).toHaveAttribute("href", "https://wa.me/2348000000011");
    expect(within(sheet).getByRole("button", { name: "Close" })).toBeInTheDocument();

    await user.click(within(sheet).getByRole("button", { name: "Suspend" }));

    expect(await screen.findByRole("dialog", { name: "Suspend Zobia Pharmacy?" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Zobia Pharmacy" })).not.toBeInTheDocument();
  });

  it("returns focus to the card's trigger when the sheet is closed with Escape or Close", async () => {
    const user = userEvent.setup();
    renderStores();
    const trigger = await cardMenuTrigger();

    await user.click(trigger);
    await screen.findByRole("dialog", { name: "Zobia Pharmacy" });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(trigger).toHaveFocus());

    await user.click(trigger);
    await user.click(within(await screen.findByRole("dialog", { name: "Zobia Pharmacy" })).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(trigger).toHaveFocus());
  });
});

describe("Store page Actions menu", () => {
  beforeEach(() => {
    resetStores();
  });

  it("keeps the row items and adds Billing history, Activity log, Archive and Delete, without Open store", async () => {
    const user = userEvent.setup();
    const store = {
      id: "st-1",
      name: "Zobia Pharmacy",
      owner: { id: "owner-1", name: "Ifeanyi Zobia", email: "ifeanyi@example.com", phone: "0800 000 0011" },
      owner_whatsapp: "2348000000011",
      owner_store_count: 1,
      currency: "NGN",
      status: "Active",
      is_demo: false,
      is_archived: false,
      subscription: null,
      plan_summary: null,
      account_manager: null,
      account_manager_is_explicit: false,
      sync: { device_id: null },
    } as unknown as AdminStoreDetail;
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
        <StoreDetailActions store={store} onChanged={() => undefined} />
      </QueryClientProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Actions for Zobia Pharmacy" }));
    const menu = await screen.findByRole("menu");

    expect(itemNames(menu)).toEqual([...SEVEN.slice(1), "Billing history", "Activity log", "Archive", "Delete"]);
  });
});

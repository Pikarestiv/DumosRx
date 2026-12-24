import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StoreDetailActions } from "@/components/admin/stores/details/store-detail-actions";
import type { AdminStoreDetail } from "@/lib/types/admin-store-detail";
import { renderStores, resetStores, state, storeRow } from "./helpers/admin-stores";
import { minted, openHelp, responses, wireSignInEndpoints, zobia } from "./helpers/help-sign-in";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("./helpers/nav-mock")).navigationMock());
vi.mock("@/components/ui/server-selector", () => ({
  getCurrentEnvironmentName: () => "Production Server",
  ServerSelector: () => null,
}));
vi.mock("@/lib/constants", async () => {
  const actual = await vi.importActual<typeof import("@/lib/constants")>("@/lib/constants");
  return { ...actual, getAppURL: () => "https://app.dumosrx.com" };
});

function held<T>() {
  let release: (value: T) => void = () => undefined;
  const promise = new Promise<T>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

const halima = () =>
  storeRow({ id: "st-2", name: "Halima Pharmacy", owner: "Halima Sani", owner_id: "owner-2", owner_whatsapp: "2348000000022", owner_phone: "0800 000 0022" });

describe("Help them sign in never shows a credential for the wrong store or option", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    vi.setSystemTime(new Date("2026-12-24T12:00:00Z"));
    Element.prototype.hasPointerCapture = Element.prototype.hasPointerCapture || (() => false);
    Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || (() => {});
    minted.length = 0;
    responses.clear();
    resetStores();
    state.rows = [zobia(), halima()];
    wireSignInEndpoints();
  });

  afterEach(() => vi.useRealTimers());

  it("drops a link that arrives after Done, so the next store's dialog shows nothing to send", async () => {
    const link = held<{ key: string; expires_in: number }>();
    responses.set("admin/stores/st-1/onboarding-link", () => link.promise);
    const user = userEvent.setup();
    renderStores();

    let dialog = await openHelp(user);
    await user.click(within(dialog).getByRole("button", { name: "Make sign-in link" }));
    await user.click(within(dialog).getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await act(async () => {
      link.release({ key: "zobia-owner-key", expires_in: 1800 });
      await Promise.resolve();
    });

    dialog = await openHelp(user, "Halima Pharmacy");
    expect(within(dialog).getByText("Halima Sani, Halima Pharmacy")).toBeInTheDocument();
    expect(within(dialog).queryByText(/start#key=/)).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("link", { name: /Send on WhatsApp/ })).not.toBeInTheDocument();
  });

  it("drops a code that arrives after the admin switched to another option", async () => {
    const code = held<{ code: string; expires_at: string }>();
    responses.set("admin/stores/st-1/relink-code", () => code.promise);
    const user = userEvent.setup();
    renderStores();

    const dialog = await openHelp(user);
    await user.click(within(dialog).getByRole("radio", { name: /Till re-link code/ }));
    await user.click(within(dialog).getByRole("button", { name: "Make code" }));
    await user.click(within(dialog).getByRole("radio", { name: /Sign-in link/ }));
    await act(async () => {
      code.release({ code: "A3K9XP2W", expires_at: "2026-12-24T12:15:00Z" });
      await Promise.resolve();
    });

    expect(within(dialog).queryByText("A3K9XP2W")).not.toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Make sign-in link" })).toBeInTheDocument();
  });

  it("mints once when the button is double-clicked", async () => {
    const link = held<{ key: string; expires_in: number }>();
    responses.set("admin/stores/st-1/onboarding-link", () => link.promise);
    const user = userEvent.setup();
    renderStores();

    const dialog = await openHelp(user);
    await user.dblClick(within(dialog).getByRole("button", { name: "Make sign-in link" }));
    await act(async () => {
      link.release({ key: "k", expires_in: 1800 });
      await Promise.resolve();
    });

    await within(dialog).findByText(/start#key=k/);
    expect(minted).toHaveLength(1);
  });

  it("says the link has expired, withdraws Copy and WhatsApp, and offers a new one", async () => {
    responses.set("admin/stores/st-1/onboarding-link", () => Promise.resolve({ key: "first", expires_in: 1800 }));
    const user = userEvent.setup();
    renderStores();

    const dialog = await openHelp(user);
    await user.click(within(dialog).getByRole("button", { name: "Make sign-in link" }));
    await within(dialog).findByText(/start#key=first/);

    act(() => {
      vi.setSystemTime(new Date("2026-12-24T12:30:01Z"));
      vi.advanceTimersByTime(15_000);
    });

    expect(within(dialog).getByText("This link has expired.")).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Copy" })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("link", { name: /Send on WhatsApp/ })).not.toBeInTheDocument();

    responses.set("admin/stores/st-1/onboarding-link", () => Promise.resolve({ key: "second", expires_in: 1800 }));
    await user.click(within(dialog).getByRole("button", { name: "Make a new one" }));
    expect(await within(dialog).findByText(/start#key=second/)).toBeInTheDocument();
    expect(minted).toHaveLength(2);
  });

  it("explains a store without an owner instead of showing an empty dialog", async () => {
    state.rows = [{ ...zobia(), owner_id: null, owner: "N/A" }];
    const user = userEvent.setup();
    renderStores();

    const dialog = await openHelp(user);

    expect(within(dialog).getByText("This store has no owner account, so there is no one to help sign in.")).toBeInTheDocument();
    expect(within(dialog).queryByRole("radio")).not.toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Done" })).toBeInTheDocument();
  });
});

describe("Help them sign in on the store page", () => {
  beforeEach(() => {
    minted.length = 0;
    responses.clear();
    resetStores();
    responses.set("admin/stores/branch-2/onboarding-link", () => Promise.resolve({ key: "branch-key", expires_in: 1800 }));
    wireSignInEndpoints();
  });

  it("offers Send on WhatsApp from the payload's international number", async () => {
    const store = {
      id: "branch-2",
      name: "Nkiru Nnewi",
      status: "Active",
      is_demo: false,
      is_archived: false,
      created_at: "2026-10-01T10:00:00Z",
      revenue: "₦0",
      owner: { id: "owner-9", name: "Nkiru Obi", email: "nkiru@example.com", phone: "0801 111 2222" },
      owner_whatsapp: "2348011112222",
      subscription: null,
      account_manager: null,
      account_manager_is_explicit: false,
      sync: { device_id: null },
    } as unknown as AdminStoreDetail;
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
        <StoreDetailActions store={store} onChanged={() => undefined} />
      </QueryClientProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Actions for Nkiru Nnewi" }));
    await user.click(await screen.findByRole("menuitem", { name: "Help them sign in" }));
    const dialog = await screen.findByRole("dialog", { name: "Help them sign in" });
    await user.click(within(dialog).getByRole("button", { name: "Make sign-in link" }));

    const link = "https://app.dumosrx.com/start#key=branch-key";
    expect(await within(dialog).findByRole("link", { name: /Send on WhatsApp/ })).toHaveAttribute(
      "href",
      `https://wa.me/2348011112222?text=${encodeURIComponent(link)}`,
    );
  });
});

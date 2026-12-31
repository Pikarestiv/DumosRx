import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { StoreStorefrontCard } from "@/components/admin/stores/details/store-storefront-card";
import { STOREFRONT_BASE_URL } from "@/lib/constants";
import { useAdminAuthStore } from "@/lib/store/use-admin-auth-store";
import type { AdminStoreDetail } from "@/lib/types/admin-store-detail";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));

vi.mock("@/lib/api/client", () => ({ webApiClient: { request } }));

const storeWith = (storefront: Partial<AdminStoreDetail["storefront"]> = {}) =>
  ({
    id: "store-1",
    name: "Zobia Pharmacy",
    storefront: { online_store_enabled: true, store_slug: "zobia-pharmacy", pending_rebuild: false, dirty_since: null, ...storefront },
  }) as unknown as AdminStoreDetail;

const signInAs = (role: string, permissions: string[] = ["manage_account_status"]) =>
  useAdminAuthStore.setState({ user: { id: "u1", email: "a@dumosrx.com", first_name: "A", last_name: "B", role, effective_permissions: permissions } as never });

function renderCard(store: AdminStoreDetail) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false }, queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <StoreStorefrontCard store={store} />
    </QueryClientProvider>,
  );
}

const toggleCalls = () => request.mock.calls.filter(([url]) => url === "admin/stores/store-1/storefront");

describe("Online store card", () => {
  beforeEach(() => {
    request.mockReset();
    request.mockResolvedValue({ message: "ok" });
    signInAs("platform_admin");
  });

  it("turns a store on at once", async () => {
    renderCard(storeWith({ online_store_enabled: false }));

    await userEvent.click(screen.getByRole("switch", { name: "Online store on" }));

    await waitFor(() => expect(toggleCalls()).toHaveLength(1));
    expect(toggleCalls()[0][1]).toMatchObject({ method: "PUT", body: { enabled: true } });
  });

  it("asks before turning a store off, and leaves it on when the admin cancels", async () => {
    renderCard(storeWith());

    await userEvent.click(screen.getByRole("switch", { name: "Online store on" }));
    const dialog = screen.getByRole("dialog", { name: "Turn off Zobia Pharmacy's online store?" });
    expect(dialog).toHaveClass("max-sm:bottom-0");
    expect(
      within(dialog).getByText("Customers can't order from it until it's back on. Its pages stay up until the next rebuild. Open orders stay, and customers can still track them."),
    ).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(request).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("switch", { name: "Online store on" }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Turn it off" }));

    await waitFor(() => expect(toggleCalls()).toHaveLength(1));
    expect(toggleCalls()[0][1]).toMatchObject({ body: { enabled: false } });
  });

  it("shows the state but no switch or address control without manage_account_status", () => {
    signInAs("platform_admin", []);
    renderCard(storeWith());

    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(screen.getByText("On")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /change address/i })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open" })).toHaveAttribute("href", `https://${STOREFRONT_BASE_URL}/zobia-pharmacy`);
  });

  it("copies the full storefront link", async () => {
    const user = userEvent.setup();
    renderCard(storeWith());

    await user.click(screen.getByRole("button", { name: "Copy link" }));

    expect(await navigator.clipboard.readText()).toBe(`https://${STOREFRONT_BASE_URL}/zobia-pharmacy`);
  });

  it.each([
    ["off", { online_store_enabled: false, pending_rebuild: true }, "Off. Customers can't order online. Its pages stay up until the next rebuild."],
    ["waiting for a rebuild", { pending_rebuild: true, dirty_since: "2 hours ago" }, "Saved changes go live at the next rebuild (changed 2 hours ago)."],
    ["live with no publish time from the server", { last_published_at: null }, "Live and up to date."],
  ])("says when the store is %s", (_label, storefront, line) => {
    renderCard(storeWith(storefront));

    expect(screen.getByText(line)).toBeInTheDocument();
  });

  it("says when the live store was last published", () => {
    renderCard(storeWith({ last_published_at: "2026-12-24T07:40:00Z" }));

    expect(screen.getByText(/^Live and up to date\. Last updated \d{2}\/12\/2026 \d{2}:40/)).toBeInTheDocument();
  });

  it("sets the address on a store that has none without asking", async () => {
    renderCard(storeWith({ online_store_enabled: false, store_slug: null }));

    await userEvent.click(screen.getByRole("button", { name: /set address/i }));
    await userEvent.type(screen.getByLabelText(/storefront address/i), "zobia-owerri");
    await userEvent.click(screen.getByRole("button", { name: /^save address$/i }));

    await waitFor(() => expect(toggleCalls()).toHaveLength(1));
    expect(toggleCalls()[0][1]).toMatchObject({ body: { enabled: false, store_slug: "zobia-owerri" } });
  });

  it("does not submit an empty address", async () => {
    renderCard(storeWith({ online_store_enabled: false, store_slug: null }));

    await userEvent.click(screen.getByRole("button", { name: /set address/i }));
    await userEvent.click(screen.getByRole("button", { name: /^save address$/i }));

    expect(request).not.toHaveBeenCalled();
  });

  it("confirms before replacing a live address, naming the link that breaks", async () => {
    renderCard(storeWith());

    await userEvent.click(screen.getByRole("button", { name: /change address/i }));
    await userEvent.clear(screen.getByLabelText(/storefront address/i));
    await userEvent.type(screen.getByLabelText(/storefront address/i), "new-address");
    await userEvent.click(screen.getByRole("button", { name: /^save address$/i }));

    expect(request).not.toHaveBeenCalled();
    expect(screen.getByText(new RegExp(`${STOREFRONT_BASE_URL}/zobia-pharmacy.*stop working`))).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /change the address/i }));

    await waitFor(() => expect(toggleCalls()).toHaveLength(1));
    expect(toggleCalls()[0][1]).toMatchObject({ body: { enabled: true, store_slug: "new-address" } });
  });

  it("offers Rebuild now only to a super admin", () => {
    const { unmount } = renderCard(storeWith());
    expect(screen.queryByRole("button", { name: /rebuild storefronts now/i })).not.toBeInTheDocument();
    unmount();

    signInAs("super_admin");
    renderCard(storeWith());
    expect(screen.getByRole("button", { name: /rebuild storefronts now/i })).toBeInTheDocument();
  });
});

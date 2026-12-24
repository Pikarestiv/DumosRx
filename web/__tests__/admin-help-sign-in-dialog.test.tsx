import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import { StoreDetailActions } from "@/components/admin/stores/details/store-detail-actions";
import type { AdminStoreDetail } from "@/lib/types/admin-store-detail";
import { asAdmin, renderStores, request, resetStores, state, storeRow } from "./helpers/admin-stores";

const environment = vi.hoisted(() => ({ name: "Production Server", appUrl: "https://app.dumosrx.com" }));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("./helpers/nav-mock")).navigationMock());
vi.mock("@/components/ui/server-selector", () => ({
  getCurrentEnvironmentName: () => environment.name,
  ServerSelector: () => null,
}));
vi.mock("@/lib/constants", async () => {
  const actual = await vi.importActual<typeof import("@/lib/constants")>("@/lib/constants");
  return { ...actual, getAppURL: () => environment.appUrl };
});

const minted: Array<[string, unknown]> = [];
const responses = new Map<string, () => Promise<unknown>>();

function wireSignInEndpoints() {
  const list = request.getMockImplementation();
  request.mockImplementation(((url: string, options?: unknown) => {
    const respond = responses.get(url);
    if (respond) {
      minted.push([url, options]);
      return respond();
    }
    return list ? list(url, options as never) : Promise.reject({ response: { status: 404 } });
  }) as never);
}

const zobia = () =>
  storeRow({ owner_id: "owner-1", owner_has_email: true, owner_whatsapp: "2348000000011", owner_phone: "0800 000 0011" });

async function openHelp(user: ReturnType<typeof userEvent.setup>) {
  const [trigger] = await screen.findAllByRole("button", { name: "Actions for Zobia Pharmacy" });
  await user.click(trigger);
  await user.click(await screen.findByRole("menuitem", { name: "Help them sign in" }));
  return screen.findByRole("dialog", { name: "Help them sign in" });
}

describe("Help them sign in", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-24T12:00:00Z"));
    Element.prototype.hasPointerCapture = Element.prototype.hasPointerCapture || (() => false);
    Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || (() => {});
    environment.name = "Production Server";
    environment.appUrl = "https://app.dumosrx.com";
    minted.length = 0;
    responses.clear();
    vi.mocked(toast.error).mockReset();
    resetStores();
    state.rows = [zobia()];
    responses.set("admin/stores/st-1/onboarding-link", () => Promise.resolve({ key: "k+/=1", expires_in: 2700 }));
    responses.set("admin/stores/st-1/relink-code", () => Promise.resolve({ code: "A3K9XP2W", expires_at: "2026-12-24T12:15:00Z" }));
    responses.set("admin/users/owner-1/reset-password", () => Promise.resolve({ message: "sent", email: "ifeanyi@example.com", temp_password: null }));
    responses.set("admin/stores/st-1/demo-link", () => Promise.resolve({ key: "demo-key" }));
    wireSignInEndpoints();
  });

  afterEach(() => vi.useRealTimers());

  it("replaces the separate re-link, one-time link and demo link items with one menu item", async () => {
    const user = userEvent.setup();
    renderStores();

    const [trigger] = await screen.findAllByRole("button", { name: "Actions for Zobia Pharmacy" });
    await user.click(trigger);

    const menu = await screen.findByRole("menu");
    expect(within(menu).getByRole("menuitem", { name: "Help them sign in" })).toBeInTheDocument();
    expect(within(menu).queryByRole("menuitem", { name: /re-link code/i })).not.toBeInTheDocument();
    expect(within(menu).queryByRole("menuitem", { name: /one-time sign-in link/i })).not.toBeInTheDocument();
    expect(within(menu).queryByRole("menuitem", { name: /demo link/i })).not.toBeInTheDocument();
  });

  it("hides the menu item from an admin holding neither permission", async () => {
    asAdmin("platform_admin", ["view_platform_data"]);
    const user = userEvent.setup();
    renderStores();

    const [trigger] = await screen.findAllByRole("button", { name: "Actions for Zobia Pharmacy" });
    await user.click(trigger);

    await screen.findByRole("menu");
    expect(screen.queryByRole("menuitem", { name: "Help them sign in" })).not.toBeInTheDocument();
  });

  it("offers only New password to an admin holding reset_user_passwords alone", async () => {
    asAdmin("platform_admin", ["view_platform_data", "reset_user_passwords"]);
    const user = userEvent.setup();
    renderStores();

    const dialog = await openHelp(user);

    expect(within(dialog).getByRole("radio", { name: /New password/ })).toBeInTheDocument();
    expect(within(dialog).queryByRole("radio", { name: /Sign-in link/ })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("radio", { name: /Till re-link code/ })).not.toBeInTheDocument();
  });

  it("offers the link and the code, not New password, to an admin holding impersonate_store alone", async () => {
    asAdmin("platform_admin", ["view_platform_data", "impersonate_store"]);
    const user = userEvent.setup();
    renderStores();

    const dialog = await openHelp(user);

    expect(within(dialog).getByRole("radio", { name: /Sign-in link/ })).toBeInTheDocument();
    expect(within(dialog).getByRole("radio", { name: /Till re-link code/ })).toBeInTheDocument();
    expect(within(dialog).queryByRole("radio", { name: /New password/ })).not.toBeInTheDocument();
  });

  it("makes nothing until the button is pressed, then shows the link once with its real lifetime", async () => {
    const user = userEvent.setup();
    renderStores();

    const dialog = await openHelp(user);
    expect(within(dialog).getByText("Ifeanyi Zobia, Zobia Pharmacy")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("radio", { name: /Till re-link code/ }));
    await user.click(within(dialog).getByRole("radio", { name: /Sign-in link/ }));
    expect(minted).toEqual([]);

    await user.click(within(dialog).getByRole("button", { name: "Make sign-in link" }));

    const link = "https://app.dumosrx.com/start#key=k%2B%2F%3D1";
    expect(await within(dialog).findByText(link)).toBeInTheDocument();
    expect(minted).toEqual([["admin/stores/st-1/onboarding-link", { method: "POST" }]]);
    expect(within(dialog).getByText("Link ready, works until 24/12/2026 12:45")).toBeInTheDocument();
    expect(within(dialog).getByText(/Works once, for 45 minutes\./)).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: /Send on WhatsApp/ })).toHaveAttribute(
      "href",
      `https://wa.me/2348000000011?text=${encodeURIComponent(link)}`,
    );
    expect(
      within(dialog).getByText("Anyone with this link can get in, so send it only to 0800 000 0011. Your name goes in the activity log."),
    ).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Copy" }));
    expect(await navigator.clipboard.readText()).toBe(link);
  });

  it("forgets the link when the dialog is closed, so reopening shows no credential", async () => {
    const user = userEvent.setup();
    renderStores();

    let dialog = await openHelp(user);
    await user.click(within(dialog).getByRole("button", { name: "Make sign-in link" }));
    await within(dialog).findByText(/start#key=/);
    await user.click(within(dialog).getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    dialog = await openHelp(user);
    expect(within(dialog).queryByText(/start#key=/)).not.toBeInTheDocument();
    expect(minted).toHaveLength(1);
  });

  it("hides the WhatsApp button when the owner has no WhatsApp number", async () => {
    state.rows = [{ ...zobia(), owner_whatsapp: null, owner_phone: null }];
    const user = userEvent.setup();
    renderStores();

    const dialog = await openHelp(user);
    await user.click(within(dialog).getByRole("button", { name: "Make sign-in link" }));
    await within(dialog).findByText(/start#key=/);

    expect(within(dialog).queryByRole("link", { name: /Send on WhatsApp/ })).not.toBeInTheDocument();
    expect(within(dialog).getByText(/send it only to the owner\./)).toBeInTheDocument();
  });

  it("warns when a non-production API would hand out a production app link", async () => {
    environment.name = "Local Server";
    const user = userEvent.setup();
    renderStores();

    const dialog = await openHelp(user);
    await user.click(within(dialog).getByRole("button", { name: "Make sign-in link" }));

    expect(await within(dialog).findByText(/points at production/)).toBeInTheDocument();
  });

  it("shows a refusal without any link", async () => {
    responses.set("admin/stores/st-1/onboarding-link", () => Promise.reject(new Error("This store has no owner to sign in as.")));
    const user = userEvent.setup();
    renderStores();

    const dialog = await openHelp(user);
    await user.click(within(dialog).getByRole("button", { name: "Make sign-in link" }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Could not make the sign-in link", { description: "This store has no owner to sign in as." }),
    );
    expect(within(dialog).queryByText(/start#key=/)).not.toBeInTheDocument();
  });

  it("makes a till re-link code with wording true to what the code can do", async () => {
    const user = userEvent.setup();
    renderStores();

    const dialog = await openHelp(user);
    await user.click(within(dialog).getByRole("radio", { name: /Till re-link code/ }));
    expect(
      within(dialog).getByText(
        "A one-time code, good for 15 minutes, that signs a till back in to this store without the owner's password. It only works on a till that already has this store on it, not a new or wiped browser.",
      ),
    ).toBeInTheDocument();
    expect(minted).toEqual([]);

    await user.click(within(dialog).getByRole("button", { name: "Make code" }));

    expect(await within(dialog).findByText("A3K9XP2W")).toBeInTheDocument();
    expect(minted).toEqual([["admin/stores/st-1/relink-code", { method: "POST" }]]);
    expect(within(dialog).getByText("Code ready, works until 24/12/2026 12:15")).toBeInTheDocument();
  });

  it("sends the reset link for the store being viewed, and only on the button", async () => {
    const user = userEvent.setup();
    renderStores();

    const dialog = await openHelp(user);
    await user.click(within(dialog).getByRole("radio", { name: /New password/ }));
    expect(
      within(dialog).getByText("Sends the owner a link to choose a new one. Their current password keeps working until they use it."),
    ).toBeInTheDocument();
    expect(minted).toEqual([]);

    await user.click(within(dialog).getByRole("button", { name: "Send reset link" }));

    expect(await within(dialog).findByText("Reset link sent to ifeanyi@example.com")).toBeInTheDocument();
    expect(minted).toEqual([["admin/users/owner-1/reset-password", { method: "POST", body: { store_id: "st-1" } }]]);
  });

  it("keeps New password visible but unsendable when the owner has no email", async () => {
    state.rows = [{ ...zobia(), owner_has_email: false }];
    const user = userEvent.setup();
    renderStores();

    const dialog = await openHelp(user);
    await user.click(within(dialog).getByRole("radio", { name: /New password/ }));

    expect(within(dialog).getByText("No email on file")).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Send reset link" })).not.toBeInTheDocument();
  });

  it("offers a test store's demo link instead of a one-time link, and only rotates it after confirming", async () => {
    state.rows = [{ ...zobia(), is_demo: true }];
    const user = userEvent.setup();
    renderStores();

    const dialog = await openHelp(user);
    expect(within(dialog).queryByRole("radio", { name: /Sign-in link/ })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole("radio", { name: /Demo link/ }));
    await user.click(within(dialog).getByRole("button", { name: "Show demo link" }));

    expect(await within(dialog).findByText("https://app.dumosrx.com/start#key=demo-key")).toBeInTheDocument();
    expect(minted).toEqual([["admin/stores/st-1/demo-link", { method: "POST", body: { regenerate: false } }]]);

    await user.click(within(dialog).getByRole("button", { name: "Make a new demo link" }));
    const confirm = await screen.findByRole("dialog", { name: "Make a new demo link?" });
    expect(minted).toHaveLength(1);
    await user.click(within(confirm).getByRole("button", { name: "Make new link" }));

    await waitFor(() => expect(minted).toHaveLength(2));
    expect(minted[1]).toEqual(["admin/stores/st-1/demo-link", { method: "POST", body: { regenerate: true } }]);
  });
});

describe("Help them sign in from the store page", () => {
  beforeEach(() => {
    minted.length = 0;
    responses.clear();
    resetStores();
    responses.set("admin/users/owner-9/reset-password", () => Promise.resolve({ message: "sent", email: "nkiru@example.com", temp_password: null }));
    wireSignInEndpoints();
  });

  it("sends the reset with the branch's own store id and the owner's id", async () => {
    const store = {
      id: "branch-2",
      name: "Nkiru Nnewi",
      status: "Active",
      is_demo: false,
      is_archived: false,
      created_at: "2026-10-01T10:00:00Z",
      revenue: "₦0",
      owner: { id: "owner-9", name: "Nkiru Obi", email: "nkiru@example.com", phone: "0801 111 2222" },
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
    await user.click(within(dialog).getByRole("radio", { name: /New password/ }));
    await user.click(within(dialog).getByRole("button", { name: "Send reset link" }));

    expect(await within(dialog).findByText("Reset link sent to nkiru@example.com")).toBeInTheDocument();
    expect(minted).toEqual([["admin/users/owner-9/reset-password", { method: "POST", body: { store_id: "branch-2" } }]]);
  });
});

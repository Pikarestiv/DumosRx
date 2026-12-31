import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { StoreStorefrontTab } from "@/components/admin/stores/details/store-storefront-tab";
import { useAdminAuthStore } from "@/lib/store/use-admin-auth-store";
import type { AdminStoreDetail, AdminStorefrontEntitlements } from "@/lib/types/admin-store-detail";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));

vi.mock("@/lib/api/client", () => ({ webApiClient: { request } }));

const ALL_THEMES = ["emerald", "forest", "navy", "rose", "amber", "slate", "violet", "workshop", "clinic", "studio", "market", "boutique", "grove"];
const PRESETS = ["workshop", "clinic", "studio", "market", "boutique", "grove"];

const ENTERPRISE: AdminStorefrontEntitlements = {
  allowed_presets: PRESETS,
  custom_accent_colour: true,
  checkout_whatsapp: true,
  checkout_transfer_mobile_money: true,
  services_on_storefront: true,
  visitor_language_switch: true,
  owner_self_edit_look: true,
  max_online_products: null,
};

const STARTER: AdminStorefrontEntitlements = {
  ...ENTERPRISE,
  allowed_presets: ["clinic"],
  custom_accent_colour: false,
  checkout_transfer_mobile_money: false,
  visitor_language_switch: false,
  max_online_products: 50,
};

const WEEKDAY = { open: "08:00", close: "20:00" };

const storeWith = (storefront: Partial<AdminStoreDetail["storefront"]> = {}) =>
  ({
    id: "store-1",
    name: "Zobia Pharmacy",
    store_type: "pharmacy",
    currency: "NGN",
    storefront: {
      online_store_enabled: true,
      store_slug: "zobia",
      pending_rebuild: false,
      dirty_since: null,
      theme: "clinic",
      available_themes: ALL_THEMES,
      plan: "enterprise",
      entitlements: ENTERPRISE,
      last_published_at: null,
      transfer_bank_name: null,
      transfer_account_number: null,
      transfer_account_name: null,
      transfer_note: null,
      ...storefront,
    },
  }) as unknown as AdminStoreDetail;

const signInAs = (role: string) =>
  useAdminAuthStore.setState({ user: { id: "u1", email: "a@dumosrx.com", first_name: "A", last_name: "B", role } });

function renderTab(store: AdminStoreDetail) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false }, queries: { retry: false, gcTime: 0 } } });
  const ui = (value: AdminStoreDetail) => (
    <QueryClientProvider client={client}>
      <StoreStorefrontTab store={value} />
    </QueryClientProvider>
  );
  const view = render(ui(store));
  return { ...view, rerenderWith: (value: AdminStoreDetail) => view.rerender(ui(value)) };
}

const settingsCalls = () => request.mock.calls.filter(([url]) => String(url).endsWith("/storefront/settings"));
const saveBar = () => screen.queryByRole("region", { name: "Unsaved storefront changes" });
const save = () => userEvent.click(within(saveBar() as HTMLElement).getByRole("button", { name: "Save changes" }));
const sentBody = async () => {
  await waitFor(() => expect(settingsCalls()).toHaveLength(1));
  return settingsCalls()[0][1].body;
};

describe("Storefront tab settings", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    request.mockReset();
    request.mockResolvedValue({ message: "ok" });
    signInAs("super_admin");
  });

  it("saves nothing until Save, then sends one request with only what changed", async () => {
    renderTab(storeWith());
    expect(saveBar()).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Studio style" }));
    await userEvent.click(screen.getByRole("button", { name: "Colour 2 of 8, #0F6B58" }));
    await userEvent.type(screen.getByLabelText("Tagline"), "Open late");

    expect(request).not.toHaveBeenCalled();
    expect(saveBar()).toHaveTextContent("3 changes not saved: style, colour and tagline");
    expect(saveBar()).toHaveTextContent("Changes go live at the next rebuild.");

    await save();

    expect(await sentBody()).toEqual({ theme: "studio", accent: "#0F6B58", tagline: "Open late" });
    expect(request).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(saveBar()).toBeNull());
  });

  it("puts every field back when the admin discards", async () => {
    renderTab(storeWith({ tagline: "Always open" }));

    await userEvent.clear(screen.getByLabelText("Tagline"));
    await userEvent.click(within(saveBar() as HTMLElement).getByRole("button", { name: "Discard" }));

    expect(screen.getByLabelText("Tagline")).toHaveValue("Always open");
    expect(saveBar()).toBeNull();
  });

  it("keeps unsaved edits when the page refetches the store", async () => {
    const view = renderTab(storeWith());

    await userEvent.type(screen.getByLabelText("Tagline"), "Draft");
    view.rerenderWith(storeWith({ pending_rebuild: true, dirty_since: "1 minute ago" }));

    expect(screen.getByLabelText("Tagline")).toHaveValue("Draft");
    expect(saveBar()).toHaveTextContent("1 change not saved: tagline");
  });

  it("warns before the page is left with unsaved edits, and not otherwise", async () => {
    renderTab(storeWith());
    const leave = () => window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

    expect(leave()).toBe(true);
    await userEvent.type(screen.getByLabelText("Tagline"), "x");
    expect(leave()).toBe(false);
  });

  it("shows another admin everything read-only, with no save bar, rebuild or suggested bank split", () => {
    signInAs("platform_admin");
    renderTab(storeWith({ payment_instructions: "Bank: GTBank\nAccount number: 0123456789\nAccount name: Zobia" }));

    expect(screen.getByLabelText("Bank")).toHaveValue("");
    expect(screen.queryByText(/we split the old note/i)).toBeNull();
    expect(screen.queryByRole("button", { name: "Set each day" })).toBeNull();
    expect(screen.getByRole("button", { name: "Studio style" })).toBeDisabled();
    expect(screen.getByLabelText("Tagline")).toBeDisabled();
    expect(screen.getByLabelText("Bank")).toBeDisabled();
    expect(screen.getByLabelText("Show services")).toBeDisabled();
    expect(screen.queryByRole("button", { name: /rebuild storefronts now/i })).toBeNull();
  });

  it("on Starter offers the classic colours on the default style and marks other styles as not on the plan", async () => {
    renderTab(storeWith({ plan: "starter", entitlements: STARTER }));

    expect(screen.getByRole("button", { name: "Studio style" })).toBeDisabled();
    expect(screen.getAllByText("Not on Starter")).toHaveLength(5);
    expect(screen.queryByRole("button", { name: "Colour 2 of 8, #0F6B58" })).toBeNull();
    expect(screen.getByText("Starter doesn't show transfers at checkout.")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Navy colour" }));
    expect(screen.getByRole("button", { name: "Clinic style" })).toHaveAttribute("aria-pressed", "true");
    await save();

    expect(await sentBody()).toEqual({ theme: "navy" });
  });

  it("on Starter shows the style customers see, not an out-of-plan saved one, and lets the admin make it the saved style", async () => {
    renderTab(storeWith({ theme: "studio", plan: "starter", entitlements: STARTER }));

    expect(screen.getByRole("button", { name: "Clinic style" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Studio style" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "Studio style" })).toBeDisabled();
    expect(screen.getByText("Saved as Studio, which Starter doesn't include. Customers see Clinic.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Navy colour" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Clinic style" }));
    expect(screen.queryByText(/which Starter doesn't include/)).toBeNull();
    await save();

    expect(await sentBody()).toEqual({ theme: "clinic" });
  });

  it("says a style below Enterprise keeps its own colour, naming the plan", () => {
    renderTab(storeWith({ theme: "studio", plan: "pro", entitlements: { ...STARTER, allowed_presets: ["clinic", "studio"] } }));

    expect(screen.getByRole("button", { name: "Studio style" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("This style uses its own colour. Pro doesn't include a colour of your own.")).toBeInTheDocument();
  });

  it("enables every style and any colour against an older server that sends no plan", () => {
    renderTab(storeWith({ plan: undefined, entitlements: undefined }));

    expect(screen.getByRole("button", { name: "Grove style" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Colour 2 of 8, #0F6B58" })).toBeInTheDocument();
    expect(screen.queryByText(/^Not on/)).toBeNull();
  });

  it("refuses to save a bad colour code or WhatsApp number", async () => {
    renderTab(storeWith());

    await userEvent.type(screen.getByLabelText("WhatsApp for orders"), "0803 123 4567");

    expect(screen.getByText(/start with \+/i)).toBeInTheDocument();
    expect(within(saveBar() as HTMLElement).getByRole("button", { name: "Save changes" })).toBeDisabled();
    await userEvent.type(screen.getByLabelText("Colour code"), "#7d7d7d");
    expect(screen.getByRole("alert")).toHaveTextContent(/hard to read/i);
  });
});

describe("Storefront tab pickup and hours", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    request.mockReset();
    request.mockResolvedValue({ message: "ok" });
    signInAs("super_admin");
  });

  const hours = { mon: WEEKDAY, tue: WEEKDAY, wed: WEEKDAY, thu: WEEKDAY, fri: WEEKDAY, sat: { open: "08:00", close: "18:00" } };

  it("edits a group of days in one row and sends every day in it", async () => {
    renderTab(storeWith({ opening_hours: hours }));

    expect(screen.getByText("Monday to Friday")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Monday to Friday closes at"), { target: { value: "21:00" } });
    expect(screen.getByText("Monday to Friday")).toBeInTheDocument();
    await save();

    const sent = await sentBody();
    expect(Object.keys(sent)).toEqual(["opening_hours"]);
    expect(sent.opening_hours.fri).toEqual({ open: "08:00", close: "21:00" });
    expect(sent.opening_hours.sat).toEqual({ open: "08:00", close: "18:00" });
  });

  it("names the one day that changed, and opens all seven days on Set each day", async () => {
    renderTab(storeWith({ opening_hours: hours }));

    await userEvent.click(screen.getByRole("switch", { name: "Sunday open" }));
    expect(saveBar()).toHaveTextContent("1 change not saved: Sunday hours");

    await userEvent.click(screen.getByRole("button", { name: "Set each day" }));
    expect(screen.getByRole("switch", { name: "Wednesday open" })).toBeChecked();
    expect(screen.getByRole("switch", { name: "Sunday open" })).toBeChecked();
  });

  it("keeps an unusual saved pickup time as a choice, and can hide it", async () => {
    renderTab(storeWith({ pickup_minutes: 25 }));

    expect(screen.getByLabelText("Ready for pickup in")).toHaveValue("25");
    await userEvent.selectOptions(screen.getByLabelText("Ready for pickup in"), "Don't show");
    await save();

    expect(await sentBody()).toEqual({ pickup_minutes: null });
  });

  it("shows the delivery note only once the store delivers, and sends the delivery set together", async () => {
    renderTab(storeWith());
    expect(screen.queryByLabelText("Delivery note")).toBeNull();

    await userEvent.click(screen.getByLabelText(/this store delivers/i));
    await userEvent.type(screen.getByLabelText("Delivery note"), "Owerri only");
    await save();

    expect(await sentBody()).toEqual({ delivery_available: true, delivery_note: "Owerri only", pay_on_delivery: false });
  });

  it("saves the opening language and the visitor switch together", async () => {
    renderTab(storeWith());

    await userEvent.selectOptions(screen.getByLabelText("The store opens in"), "fr");
    await userEvent.click(screen.getByLabelText("Let visitors switch language"));
    await save();

    expect(await sentBody()).toEqual({ locale: "fr", enabled_locales: ["fr", "en"] });
  });
});

describe("Storefront tab bank details", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    request.mockReset();
    request.mockResolvedValue({ message: "ok" });
    signInAs("super_admin");
  });

  it("splits a clearly labelled old note into the fields for the admin to check and save", async () => {
    renderTab(storeWith({ payment_instructions: "Bank: GTBank\nAccount number: 0123456789\nAccount name: Zobia Pharmacy" }));

    expect(screen.getByLabelText("Bank")).toHaveValue("GTBank");
    expect(screen.getByText(/we split the old note/i)).toBeInTheDocument();
    expect(saveBar()).toHaveTextContent("1 change not saved: bank details");
    await save();

    expect(await sentBody()).toEqual({
      transfer_bank_name: "GTBank",
      transfer_account_number: "0123456789",
      transfer_account_name: "Zobia Pharmacy",
      transfer_note: null,
    });
  });

  it("keeps a note it cannot split under Other ways to pay, without making the form dirty, and saves it with the fields", async () => {
    renderTab(storeWith({ payment_instructions: "MTN MoMo 677 000 000" }));

    expect(screen.getByText("Customers see this note today:")).toBeInTheDocument();
    expect(screen.getByLabelText("Other ways to pay (mobile money, notes)")).toHaveValue("MTN MoMo 677 000 000");
    expect(saveBar()).toBeNull();

    await userEvent.type(screen.getByLabelText("Bank"), "UBA");
    await save();

    expect(await sentBody()).toEqual({
      transfer_bank_name: "UBA",
      transfer_account_number: null,
      transfer_account_name: null,
      transfer_note: "MTN MoMo 677 000 000",
    });
  });

  it("refuses an account number with characters a bank would not print", async () => {
    renderTab(storeWith());

    await userEvent.type(screen.getByLabelText("Account number"), "0123/456");

    expect(screen.getByText(/4 to 34 letters/i)).toBeInTheDocument();
    expect(within(saveBar() as HTMLElement).getByRole("button", { name: "Save changes" })).toBeDisabled();
  });

  it("falls back to the one text box against an older server without the fields", async () => {
    renderTab(storeWith({ transfer_bank_name: undefined, payment_instructions: "Old note" }));

    expect(screen.queryByLabelText("Bank")).toBeNull();
    fireEvent.change(screen.getByLabelText(/how to pay by transfer/i), { target: { value: "MoMo 677" } });
    await save();

    expect(await sentBody()).toEqual({ payment_instructions: "MoMo 677" });
  });
});

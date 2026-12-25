import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StoreDetailActions } from "@/components/admin/stores/details/store-detail-actions";
import { webApiClient } from "@/lib/api/client";
import { useAdminAuthStore } from "@/lib/store/use-admin-auth-store";
import type { AdminStoreDetail } from "@/lib/types/admin-store-detail";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));
const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const request = vi.spyOn(webApiClient, "request");

const preview = {
  store_id: "st-1",
  store_name: "Zobia Pharmacy",
  sales_count: 3098,
  voided_sales_count: 12,
  sales_amount: "₦7,980,200",
  products_count: 1412,
  customers_count: 37,
  sign_ins_count: 4,
  owner_deleted_too: true,
  online_store_removed: true,
  unsent_changes: [
    { device_id: "DRX-MAIN", device_label: "Main till", changes: 214, reported_at: "2026-12-24T09:12:00+00:00" },
    { device_id: "DRX-OTHER", device_label: null, changes: 1, reported_at: "2026-12-23T08:00:00+00:00" },
  ],
};

let previewBody: Record<string, unknown> = preview;
const calls = () => request.mock.calls.map(([url, options]) => [String(url), options]);

const detail = (over: Record<string, unknown> = {}) =>
  ({
    id: "st-1",
    name: "Zobia Pharmacy",
    owner: { id: "owner-1", name: "Ifeanyi Zobia", email: "ifeanyi@example.com", phone: "0800 000 0011" },
    owner_whatsapp: null,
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
    ...over,
  }) as unknown as AdminStoreDetail;

const onChanged = vi.fn();

function renderPage(store = detail()) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
      <StoreDetailActions store={store} onChanged={onChanged} />
    </QueryClientProvider>,
  );
}

async function openDelete(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Actions for Zobia Pharmacy" }));
  await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
  return screen.findByRole("dialog", { name: "Delete Zobia Pharmacy?" });
}

describe("Delete store dialog", () => {
  beforeEach(() => {
    Element.prototype.hasPointerCapture = Element.prototype.hasPointerCapture || (() => false);
    Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || (() => {});
    previewBody = preview;
    router.push.mockReset();
    onChanged.mockReset();
    request.mockReset();
    request.mockImplementation(((url: string) => {
      if (url === "admin/stores/st-1/purge-preview") return Promise.resolve(previewBody);
      if (url === "admin/stores/st-1/purge" || url === "admin/stores/st-1") return Promise.resolve({ message: "ok" });
      return Promise.reject({ response: { status: 404 } });
    }) as never);
    useAdminAuthStore.setState({ user: { id: "u1", email: "a@b.c", role: "super_admin", effective_permissions: [] } as never });
  });

  it("lists the real counts from the preview, the owner line and each device's unsent changes", async () => {
    const user = userEvent.setup();
    renderPage();

    const dialog = await openDelete(user);

    expect(within(dialog).getByText("This removes, for good:")).toBeInTheDocument();
    expect(await within(dialog).findByText("3,098 sales, worth ₦7,980,200, plus 12 voided")).toBeInTheDocument();
    expect(within(dialog).getByText("1,412 products and 37 customers")).toBeInTheDocument();
    expect(within(dialog).getByText("4 sign-ins and the online store")).toBeInTheDocument();
    expect(within(dialog).getByText("Ifeanyi Zobia's account and plan, because this is their only store")).toBeInTheDocument();
    expect(within(dialog).getByText(/^214 changes on Main till were never sent, as of its last report \(24\/12\/2026 .+\)\. They will be lost too\.$/)).toBeInTheDocument();
    expect(within(dialog).getByText(/^1 change on Unnamed device was never sent/)).toBeInTheDocument();
    expect(calls().filter(([url]) => url === "admin/stores/st-1/purge-preview")).toHaveLength(1);
  });

  it("says the owner keeps their account and plan when they have another store, counting archived stores from the preview", async () => {
    const user = userEvent.setup();
    previewBody = { ...preview, owner_deleted_too: false, owner_other_stores_count: 1, online_store_removed: false, sign_ins_count: 1, unsent_changes: [] };
    renderPage(detail({ is_archived: true, owner_store_count: 1 }));

    const dialog = await openDelete(user);

    expect(await within(dialog).findByText("1 sign-in")).toBeInTheDocument();
    expect(within(dialog).getByText("Ifeanyi Zobia keeps their account and plan for their other store.")).toBeInTheDocument();
    expect(within(dialog).queryByText(/because this is their only store/)).not.toBeInTheDocument();
  });

  it("keeps Delete for good off until the store name is typed, in any case and with spaces around", async () => {
    const user = userEvent.setup();
    renderPage();
    const dialog = await openDelete(user);
    const input = within(dialog).getByLabelText("Type Zobia Pharmacy to confirm");
    const button = within(dialog).getByRole("button", { name: "Delete for good" });

    expect(button).toBeDisabled();
    await user.type(input, "Zobia");
    expect(button).toBeDisabled();
    await user.clear(input);
    await user.type(input, "DumosRx");
    expect(button).toBeDisabled();
    await user.clear(input);
    await user.type(input, "  zobia PHARMACY ");
    expect(button).toBeEnabled();

    await user.click(button);

    await waitFor(() =>
      expect(calls()).toContainEqual(["admin/stores/st-1/purge", { method: "DELETE", body: { confirmation: "  zobia PHARMACY " } }]),
    );
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/admin/stores"));
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("sends one purge when Delete for good is pressed twice in a row", async () => {
    const user = userEvent.setup();
    request.mockImplementation(((url: string) => {
      if (url === "admin/stores/st-1/purge-preview") return Promise.resolve(previewBody);
      return new Promise(() => undefined);
    }) as never);
    renderPage();
    const dialog = await openDelete(user);
    await user.type(within(dialog).getByLabelText("Type Zobia Pharmacy to confirm"), "Zobia Pharmacy");
    const button = within(dialog).getByRole("button", { name: "Delete for good" });

    fireEvent.click(button);
    fireEvent.click(button);

    await waitFor(() => expect(button).toBeDisabled());
    expect(calls().filter(([url]) => url === "admin/stores/st-1/purge")).toHaveLength(1);
  });

  it("forgets the typed name when the dialog is closed and opened again", async () => {
    const user = userEvent.setup();
    renderPage();
    const dialog = await openDelete(user);
    await user.type(within(dialog).getByLabelText("Type Zobia Pharmacy to confirm"), "Zobia Pharmacy");

    await user.click(within(dialog).getByRole("button", { name: "Close" }));
    const again = await openDelete(user);

    expect(within(again).getByLabelText("Type Zobia Pharmacy to confirm")).toHaveValue("");
    expect(within(again).getByRole("button", { name: "Delete for good" })).toBeDisabled();
  });

  it("fills the phone footer with Delete for good alone on an archived store", async () => {
    const user = userEvent.setup();
    renderPage(detail({ is_archived: true }));
    await user.click(screen.getByRole("button", { name: "Actions for Zobia Pharmacy" }));
    await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
    const dialog = await screen.findByRole("dialog", { name: "Delete Zobia Pharmacy?" });

    expect(within(dialog).queryByRole("button", { name: "Archive instead" })).not.toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Delete for good" }).parentElement).toHaveClass("max-sm:grid-cols-1");
  });

  it("offers Archive instead, which opens the archive dialog with wording true to what archive does", async () => {
    const user = userEvent.setup();
    renderPage();
    const dialog = await openDelete(user);

    await user.click(within(dialog).getByRole("button", { name: "Archive instead" }));
    const archive = await screen.findByRole("dialog", { name: "Archive Zobia Pharmacy?" });
    expect(within(archive).getByText("Hides the store and signs everyone out. It can't sync until you bring it back. Their plan isn't changed.")).toBeInTheDocument();
    await user.click(within(archive).getByRole("button", { name: "Archive" }));

    await waitFor(() => expect(calls()).toContainEqual(["admin/stores/st-1", { method: "DELETE", body: { reason: undefined } }]));
    expect(calls().map(([url]) => url)).not.toContain("admin/stores/st-1/purge");
  });

  it("shows the counts could not be loaded without hiding the confirmation", async () => {
    const user = userEvent.setup();
    request.mockImplementation(((url: string) => Promise.reject({ response: { status: url.endsWith("purge-preview") ? 500 : 404 } })) as never);
    renderPage();

    const dialog = await openDelete(user);

    expect(await within(dialog).findByText("The counts could not be loaded. Deleting still removes everything this store holds.")).toBeInTheDocument();
    expect(within(dialog).getByLabelText("Type Zobia Pharmacy to confirm")).toBeInTheDocument();
  });

  it("shows why the delete will be refused and keeps Delete for good off even with the name typed", async () => {
    const user = userEvent.setup();
    previewBody = { ...preview, blocked_reason: "You cannot permanently delete a store owned by your own account." };
    renderPage();
    const dialog = await openDelete(user);

    expect(await within(dialog).findByText("You cannot permanently delete a store owned by your own account.")).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText("Type Zobia Pharmacy to confirm"), "Zobia Pharmacy");

    expect(within(dialog).getByRole("button", { name: "Delete for good" })).toBeDisabled();
  });

  it("never offers Delete to an admin who is not a super admin", async () => {
    const user = userEvent.setup();
    useAdminAuthStore.setState({ user: { id: "u2", email: "p@b.c", role: "platform_admin", effective_permissions: ["view_platform_data"] } as never });
    renderPage();

    await user.click(screen.getByRole("button", { name: "Actions for Zobia Pharmacy" }));
    await screen.findByRole("menu");

    expect(screen.queryByRole("menuitem", { name: "Delete" })).not.toBeInTheDocument();
    expect(calls().map(([url]) => url)).not.toContain("admin/stores/st-1/purge-preview");
  });
});

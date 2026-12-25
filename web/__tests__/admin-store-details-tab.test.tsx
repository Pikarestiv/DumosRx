import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { asAdmin, request, resetStores } from "./helpers/admin-stores";
import { detail, detailStore, renderStorePage } from "./helpers/admin-store-detail";
import type { AdminStoreDetail } from "@/lib/types/admin-store-detail";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("./helpers/nav-mock")).navigationMock());

const section = async (name: string) => (await screen.findByRole("heading", { name })).closest("section") as HTMLElement;
const value = (card: HTMLElement, label: string) => within(card).getByText(label, { selector: "dt" }).nextElementSibling;

describe("Store page Details tab", () => {
  beforeEach(() => {
    Element.prototype.hasPointerCapture = Element.prototype.hasPointerCapture || (() => false);
    Element.prototype.scrollIntoView = () => {};
    resetStores();
    detail.staff = [];
  });

  const renderDetails = async (over: Partial<AdminStoreDetail> = {}) => {
    const user = userEvent.setup();
    renderStorePage(detailStore(over));
    await user.click(await screen.findByRole("tab", { name: "Details" }));
    return user;
  };

  it("lists the store's details as rows, with Not added for a missing PCN licence and CAC number", async () => {
    await renderDetails();
    const card = await section("Store details");

    expect(value(card, "Type")).toHaveTextContent("Pharmacy");
    expect(value(card, "Address")).toHaveTextContent(/^14 Sample Street, Owerri$/);
    expect(value(card, "Money")).toHaveTextContent("Naira (₦)");
    expect(value(card, "Time zone")).toHaveTextContent("Lagos (UTC+1)");
    expect(value(card, "VAT")).toHaveTextContent("0%");
    expect(value(card, "PCN licence")).toHaveTextContent("Not added");
    expect(value(card, "CAC number")).toHaveTextContent("Not added");
    expect(within(card).getByText("st-1")).toHaveClass("font-mono");
  });

  it("shows the PCN licence row only for a pharmacy", async () => {
    await renderDetails({ store_type: "hardware" });
    const card = await section("Store details");

    expect(within(card).queryByText("PCN licence")).not.toBeInTheDocument();
    expect(within(card).getByText("CAC number")).toBeInTheDocument();
  });

  it("writes how customers pay as a sentence and says when card payments online are off", async () => {
    await renderDetails();
    const card = await section("How customers pay");

    expect(value(card, "In the shop")).toHaveTextContent("Cash, card, transfer, credit, or a mix");
    expect(value(card, "Card online")).toHaveTextContent("Paystack not connected");
  });

  it("shows the owner with Open owner and no Edit", async () => {
    await renderDetails();
    const card = await section("Owner");

    expect(within(card).getByRole("link", { name: "Open owner" })).toHaveAttribute("href", "/admin/users/details?id=owner-1");
    expect(within(card).queryByRole("button", { name: /edit/i })).not.toBeInTheDocument();
  });

  it("marks a missing owner phone Not added in amber, like the store's own rows", async () => {
    const base = detailStore();
    await renderDetails({ owner: base.owner ? { ...base.owner, phone: null } : null });
    const phone = value(await section("Owner"), "Phone");

    expect(phone).toHaveTextContent("Not added");
    expect(within(phone as HTMLElement).getByText("Not added")).toHaveClass("text-amber-700");
  });

  it("gives a super admin every status row with the corrected wording", async () => {
    await renderDetails();
    const card = within(await section("Status"));

    expect(card.getByText("Keeps it out of every total.")).toBeInTheDocument();
    expect(card.getByText("Locks the app for everyone at this store the next time each device connects. You can undo this.")).toBeInTheDocument();
    expect(card.queryByText(/Nobody at this store can use the app/)).not.toBeInTheDocument();
    expect(card.getByText("Hides the store and signs everyone out. Their plan isn't changed. You can bring it back.")).toBeInTheDocument();
    expect(card.getByText("Removes the store and all its records. This can't be undone.")).toBeInTheDocument();
    expect(card.queryByText(/billing|stops its plan|Nobody at the store can sign in/)).not.toBeInTheDocument();
  });

  it("gives an admin with manage_account_status only the Suspend row, and nobody else a Status card", async () => {
    asAdmin("platform_admin", ["view_platform_data", "manage_account_status"]);
    const user = await renderDetails();
    const card = within(await section("Status"));

    expect(card.getByRole("button", { name: "Suspend" })).toBeInTheDocument();
    expect(card.queryByRole("switch", { name: "Test store" })).not.toBeInTheDocument();
    expect(card.queryByRole("button", { name: "Archive" })).not.toBeInTheDocument();
    expect(card.queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();
    await user.click(card.getByRole("button", { name: "Suspend" }));
    expect(await screen.findByRole("dialog", { name: "Suspend Zobia Pharmacy?" })).toBeInTheDocument();
  });

  it("shows no Status card to an admin without any status permission, and never asks for the team list", async () => {
    asAdmin("platform_admin", ["view_platform_data"]);
    await renderDetails();
    await section("Looked after by");

    expect(screen.queryByRole("heading", { name: "Status" })).not.toBeInTheDocument();
    expect(request.mock.calls.map(([url]) => String(url)).filter((url) => url.startsWith("admin/account-managers"))).toEqual([]);
  });

  it("marks a test store at once through the mark-demo endpoint, with no confirmation", async () => {
    const user = await renderDetails();
    const wired = request.getMockImplementation();
    request.mockImplementation(((url: string, options?: unknown) =>
      url.endsWith("/mark-demo") ? Promise.resolve({ message: "ok" }) : wired?.(url, options as never)) as never);

    await user.click(within(await section("Status")).getByRole("switch", { name: "Test store" }));

    await waitFor(() => expect(request).toHaveBeenCalledWith("admin/stores/st-1/mark-demo", { method: "POST" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("opens the existing Archive dialog, which warns a multi-store owner about their other stores", async () => {
    const user = await renderDetails({ owner_store_count: 3 });
    await user.click(within(await section("Status")).getByRole("button", { name: "Archive" }));
    const dialog = await screen.findByRole("dialog", { name: "Archive Zobia Pharmacy?" });

    expect(within(dialog).getByText(/Ifeanyi Zobia is signed out of their other stores too, and can sign back in\./)).toBeInTheDocument();
  });

  it("keeps the multi-store line out of the Archive dialog for a single-store owner", async () => {
    const user = await renderDetails();
    await user.click(within(await section("Status")).getByRole("button", { name: "Archive" }));
    const dialog = await screen.findByRole("dialog", { name: "Archive Zobia Pharmacy?" });

    expect(within(dialog).queryByText(/other stores/)).not.toBeInTheDocument();
  });

  it("opens the existing Delete dialog from Delete for good", async () => {
    const user = await renderDetails();
    await user.click(within(await section("Status")).getByRole("button", { name: "Delete" }));

    expect(await screen.findByRole("dialog", { name: "Delete Zobia Pharmacy?" })).toBeInTheDocument();
  });

  it("says a suspended store's tills keep selling until they connect", async () => {
    await renderDetails({ status: "Suspended" });
    const card = within(await section("Status"));

    expect(card.getByText("The app is locked for everyone at this store once each device connects, until you unsuspend it.")).toBeInTheDocument();
    expect(card.getByRole("button", { name: "Unsuspend" })).toBeInTheDocument();
  });

  it("gives an archived store only Bring back and Delete", async () => {
    await renderDetails({ is_archived: true, archived_at: "Dec 03, 2026" });
    const card = within(await section("Status"));

    expect(card.getAllByRole("button").map((button) => button.textContent)).toEqual(["Bring back", "Delete"]);
    expect(card.queryByRole("switch")).not.toBeInTheDocument();
  });
});

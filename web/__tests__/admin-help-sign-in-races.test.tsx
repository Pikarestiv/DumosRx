import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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
    vi.useFakeTimers({ toFake: ["Date"] });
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
});

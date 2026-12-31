import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import UserDetailsRedirect from "@/app/admin/users/details/page";
import { nav, ownerRow, preparePointer, renderUsers, request, resetUsers, usersState } from "./helpers/admin-users";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("./helpers/nav-mock")).navigationMock());

const panel = async () => within(await screen.findByRole("dialog"));

describe("A person opens in a panel over the list, kept in the URL", () => {
  beforeEach(() => {
    preparePointer();
    resetUsers();
  });

  it("reopens the panel on refresh from ?user= and reads the person from the detail endpoint", async () => {
    nav.url = "user=u-zobia";
    renderUsers();

    expect(await (await panel()).findByRole("heading", { name: "Ifeanyi Zobia" })).toBeInTheDocument();
    expect(request).toHaveBeenCalledWith("admin/users/u-zobia");
  });

  it("drops the person from the URL when the panel closes, keeping the other filters", async () => {
    nav.url = "signed_in=never&user=u-zobia";
    renderUsers();

    await userEvent.click((await panel()).getByRole("button", { name: "Close" }));

    await waitFor(() => expect(nav.url).toBe("signed_in=never"));
  });

  it("returns focus to the row's name after Escape", async () => {
    renderUsers();
    const name = within(await screen.findByRole("table")).getByRole("link", { name: "Ifeanyi Zobia" });

    await userEvent.click(name);
    await (await panel()).findByRole("heading", { name: "Ifeanyi Zobia" });
    await userEvent.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(nav.url).toBe("");
    await waitFor(() => expect(within(screen.getByRole("table")).getByRole("link", { name: "Ifeanyi Zobia" })).toHaveFocus());
  });

  it("adds a history entry when a person opens, so Back closes the panel and keeps the filters, and closing replaces it", async () => {
    nav.url = "signed_in=never&search=zob";
    renderUsers();

    await userEvent.click(within(await screen.findByRole("table")).getByRole("link", { name: "Ifeanyi Zobia" }));
    expect(nav.pushes).toEqual(["/admin/products?search=zob&signed_in=never&user=u-zobia"]);
    await (await panel()).findByRole("heading", { name: "Ifeanyi Zobia" });

    await userEvent.click((await panel()).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(nav.url).toBe("search=zob&signed_in=never"));
    expect(nav.pushes).toHaveLength(1);
  });

  it("keeps filter changes as replacements, not history entries", async () => {
    renderUsers();

    await userEvent.click(await screen.findByRole("radio", { name: "Never signed in 1" }));

    await waitFor(() => expect(nav.url).toBe("signed_in=never"));
    expect(nav.pushes).toEqual([]);
  });

  it("closes the panel when Back removes the person from the URL", async () => {
    nav.url = "user=u-zobia";
    renderUsers();
    await (await panel()).findByRole("heading", { name: "Ifeanyi Zobia" });

    act(() => nav.replace("/admin/users/"));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.queryByText("No one was found.")).not.toBeInTheDocument();
  });

  it("says so when nobody has that id", async () => {
    nav.url = "user=nobody";
    renderUsers();

    expect(await (await panel()).findByText("No one was found.")).toBeInTheDocument();
  });

  it("offers a retry when the person could not be loaded", async () => {
    usersState.detailStatus = 500;
    nav.url = "user=u-zobia";
    renderUsers();

    const view = await panel();
    expect(await view.findByText("This person could not be loaded.")).toBeInTheDocument();
    usersState.detailStatus = 200;
    await userEvent.click(view.getByRole("button", { name: "Retry" }));
    expect(await view.findByRole("heading", { name: "Ifeanyi Zobia" })).toBeInTheDocument();
  });

  it("has a back link on the phone layout that closes the panel", async () => {
    usersState.owners = [ownerRow()];
    nav.url = "user=u-zobia";
    renderUsers();

    await userEvent.click((await panel()).getByRole("button", { name: "Platform users" }));

    await waitFor(() => expect(nav.url).toBe(""));
  });

  it("sends an old /admin/users/details/?id= link to the panel", async () => {
    nav.url = "id=u-123";
    render(<UserDetailsRedirect />);

    await waitFor(() => expect(nav.url).toBe("user=u-123"));
  });

  it("sends an old details link without an id to the list", async () => {
    nav.url = "";
    render(<UserDetailsRedirect />);

    await waitFor(() => expect(request).not.toHaveBeenCalled());
    expect(nav.url).toBe("");
  });
});

import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { StoreProfileChecklistDialog } from "@/components/dashboard/store-profile-checklist-dialog";

const { routerPush, store } = vi.hoisted(() => ({
  routerPush: vi.fn(),
  store: { profile: null as Record<string, unknown> | null },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: routerPush }),
}));

vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeProfile: store.profile }),
}));

function renderDialog() {
  const onOpenChange = vi.fn();
  render(<StoreProfileChecklistDialog open onOpenChange={onOpenChange} />);
  return onOpenChange;
}

describe("Store profile checklist rows", () => {
  beforeEach(() => {
    routerPush.mockClear();
    store.profile = { name: "Pharma", address: "", phone: "080", email: "", logo_url: "", pcn_license: "", store_type: "pharmacy" };
  });

  it.each([
    [/^Business name/, "/settings/business-info#store-name"],
    [/^Logo/, "/settings/business-info#business-logo"],
    [/^Address/, "/settings/business-info#address"],
    [/^Phone number/, "/settings/business-info#phone"],
    [/^Email/, "/settings/business-info#email"],
    [/^Business registration number/, "/settings/business-info#registration-number"],
    [/^TIN/, "/settings/business-info#tax-number"],
    [/^PCN licence number/, "/settings/business-info#pcn"],
  ])("closes the dialog and opens the exact field for %s", (name, url) => {
    const onOpenChange = renderDialog();

    fireEvent.click(screen.getByRole("button", { name }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(routerPush).toHaveBeenCalledWith(url);
  });

  it("counts the same items as the Business Info page", () => {
    renderDialog();
    expect(screen.getByText("2 of 8 details provided")).toBeTruthy();
    expect(screen.getByText("25%")).toBeTruthy();
  });

  it("treats a store with no saved type as a pharmacy, as the Business Info page does", () => {
    store.profile = { ...store.profile, store_type: null };
    renderDialog();
    expect(screen.getByRole("button", { name: /^PCN licence number/ })).toBeTruthy();
  });

  it("lets a done row be opened too, as a focusable native button", () => {
    renderDialog();
    const doneRow = screen.getByRole("button", { name: /^Business name.*Done/ });

    expect(doneRow.tagName).toBe("BUTTON");
    expect(doneRow.getAttribute("type")).toBe("button");
    doneRow.focus();
    expect(document.activeElement).toBe(doneRow);
    fireEvent.click(doneRow);
    expect(routerPush).toHaveBeenCalledWith("/settings/business-info#store-name");
  });

  it("has no PCN row for a store that is not a pharmacy", () => {
    store.profile = { ...store.profile, store_type: "supermarket" };
    renderDialog();
    expect(screen.queryByRole("button", { name: /^PCN licence number/ })).toBeNull();
  });

  it("keeps the footer buttons going to the Business Info page and closing", () => {
    const onOpenChange = renderDialog();
    fireEvent.click(screen.getByRole("button", { name: /Update in Settings/ }));
    expect(routerPush).toHaveBeenCalledWith("/settings/business-info");
    fireEvent.click(screen.getByRole("button", { name: "Later" }));
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });
});

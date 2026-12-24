import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, within, fireEvent, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { match, mutations, nav, renderUi, resetCatalogMocks, state, undoAction } from "./helpers/admin-catalog";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("./helpers/nav-mock")).navigationMock());

describe("possible matches tab", () => {
  beforeEach(() => {
    resetCatalogMocks();
    nav.url = "tab=matches";
    state.matches = [match()];
  });

  it("keeps the tab in the URL and shows a count badge of possible, conflict and unmatched", async () => {
    nav.url = "";
    renderUi();
    const tab = await screen.findByRole("tab", { name: /possible matches/i });
    await waitFor(() => expect(tab).toHaveTextContent("6"));
    fireEvent.mouseDown(tab);
    expect(nav.url).toContain("tab=matches");
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Catalog" }));
    expect(nav.url).not.toContain("tab=");
  });

  it("shows labelled identity fields, store name, price, candidate and differing fields", async () => {
    renderUi();
    const list = await screen.findByRole("list", { name: /possible matches/i });
    expect(within(list).getByText("Panadol Extra")).toBeInTheDocument();
    expect(within(list).getByText("Strength 500mg · Form Tablet · Pack 24 tablets · Barcode 6009")).toBeInTheDocument();
    expect(within(list).getByText("Greenfield Pharmacy")).toBeInTheDocument();
    expect(await within(list).findByText(/Panadol · 20 tablets/)).toBeInTheDocument();
    expect(within(list).getByText("Different: strength, pack size")).toBeInTheDocument();
    expect(list.textContent).not.toMatch(/cost|stock|supplier|ab12cd34ef56|Store ab12/i);
  });

  it("requires confirmation, then posts the same decision and offers Undo", async () => {
    renderUi();
    const same = await screen.findByRole("button", { name: "Same: Panadol Extra" });
    fireEvent.click(same);
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(mutations()).toHaveLength(0);
    fireEvent.click(same);
    fireEvent.click(await screen.findByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(mutations()).toHaveLength(1));
    expect(mutations()[0][0]).toBe("admin/catalog/decisions");
    expect(mutations()[0][1]).toEqual({
      method: "POST",
      body: { type: "same", observation: { store_id: "ab12cd34ef56", store_product_id: "sp-1" }, variant_id: "var-1" },
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    undoAction().onClick();
    await waitFor(() => expect(mutations()).toHaveLength(2));
    expect(mutations()[1][0]).toBe("admin/catalog/decisions/dec-77");
  });

  it("posts different against the candidate and ignore for the observation", async () => {
    state.matches = [match(), match({ observation_id: "obs-2", store_product_id: "sp-2", name: "Febrol Plus" })];
    renderUi();
    fireEvent.click(await screen.findByRole("button", { name: "Different: Panadol Extra" }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(mutations()).toHaveLength(1));
    expect(mutations()[0][1]).toEqual({
      method: "POST",
      body: { type: "different", a: { observation: { store_id: "ab12cd34ef56", store_product_id: "sp-1" } }, b: { variant_id: "var-1" } },
    });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Different: Panadol Extra" })).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Ignore: Febrol Plus" }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(mutations()).toHaveLength(2));
    expect(mutations()[1][1]).toEqual({
      method: "POST",
      body: { type: "ignore", observation: { store_id: "ab12cd34ef56", store_product_id: "sp-2" } },
    });
  });

  it("asks which candidate when several exist before confirming", async () => {
    state.matches = [
      match({
        candidate_variant_ids: ["var-1", "var-2"],
        candidates: [
          { variant_id: "var-1", family_id: "fam-1", family_name: "Panadol", pack_size: "20 tablets" },
          { variant_id: "var-2", family_id: "fam-1", family_name: "Panadol", pack_size: "10 tablets" },
        ],
      }),
    ];
    renderUi();
    fireEvent.click(await screen.findByRole("button", { name: "Same: Panadol Extra" }));
    const chooser = await screen.findByRole("dialog", { name: /choose the variant/i });
    fireEvent.click(await within(chooser).findByRole("button", { name: /10 tablets/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(mutations()).toHaveLength(1));
    expect((mutations()[0][1] as { body: { variant_id: string } }).body.variant_id).toBe("var-2");
  });
});

import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, within, fireEvent, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { ProductPanel } from "@/app/admin/products/product-panel";
import { isOwnerField } from "@/lib/catalog-edit";
import { asRole, detail, row, mutations, nav, renderUi, request, resetCatalogMocks, state, undoAction } from "./helpers/admin-catalog";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("./helpers/nav-mock")).navigationMock());

describe("catalog detail panel", () => {
  beforeEach(() => {
    resetCatalogMocks();
    nav.url = "family=fam-1";
    state.list = [row("fam-1", "Panadol"), row("fam-2", "Panadol Extra")];
  });

  it("opens from ?family and shows provenance chips plus the competing values of a conflicting field", async () => {
    renderUi();
    const panel = await screen.findByTestId("product-panel");
    expect(await within(panel).findByText("Paracetamol")).toBeInTheDocument();
    expect(within(panel).getAllByText("NAFDAC").length).toBeGreaterThan(0);
    expect(within(panel).getByText("You")).toBeInTheDocument();
    expect(within(panel).getAllByText("Store scan").length).toBeGreaterThan(0);
    expect(within(panel).getByText("Conflicting")).toBeInTheDocument();
    const competing = within(panel).getByRole("list", { name: /competing values for strength/i });
    expect(within(competing).getByText("500mg")).toBeInTheDocument();
    expect(within(competing).getByText("650mg")).toBeInTheDocument();
    expect(within(competing).getByText("Suggestions file")).toBeInTheDocument();
  });

  it("renders the panel as a full-width sheet that is capped on large screens", async () => {
    renderUi();
    const panel = await screen.findByTestId("product-panel");
    expect(panel.className).toMatch(/\bw-full\b/);
    expect(panel.className).toMatch(/lg:max-w-2xl/);
  });

  it("lists variants with store counts and per-store differences with store names and prices", async () => {
    renderUi();
    const panel = await screen.findByTestId("product-panel");
    const variants = await within(panel).findByRole("table");
    expect(within(variants).getByText("20 tablets")).toBeInTheDocument();
    expect(within(variants).getByText("6002")).toBeInTheDocument();
    expect(within(panel).getByText(/carried by 4 stores/i)).toBeInTheDocument();
    const differences = within(panel).getByRole("list", { name: /store differences/i });
    expect(within(differences).getByText(/Greenfield Pharmacy: differs in pack size/)).toBeInTheDocument();
    expect(within(differences).getByText(/Panadol 500 · 500mg · Tablet · 24 tablets · 6009/)).toBeInTheDocument();
    expect(panel.textContent).not.toMatch(/cost|stock|supplier|ab12cd34ef56|Store ab12/i);
  });

  it("points a merged family at its survivor", async () => {
    state.detail = detail({ status: "merged", merged_into_id: "fam-2", survivor_id: "fam-2" });
    renderUi();
    fireEvent.click(await screen.findByRole("button", { name: /open the surviving family/i }));
    expect(nav.url).toContain("family=fam-2");
  });

  it("closing the panel removes the family from the URL", async () => {
    renderUi();
    const panel = await screen.findByTestId("product-panel");
    fireEvent.click(within(panel).getByRole("button", { name: /close/i }));
    expect(nav.url).not.toContain("family");
  });

  it("hides every action for a lower role and the page requests nothing", async () => {
    asRole("agent");
    renderUi();
    expect(screen.queryByTestId("product-panel")).not.toBeInTheDocument();
    expect(request).not.toHaveBeenCalled();
    renderUi(<ProductPanel familyId="fam-1" onClose={() => {}} onOpenFamily={() => {}} />);
    const panel = await screen.findByTestId("product-panel");
    await within(panel).findByText("Paracetamol");
    for (const name of [/^edit/i, /archive/i, /merge/i]) expect(within(panel).queryByRole("button", { name })).not.toBeInTheDocument();
  });

  it("edits a family field with PATCH families/{id} and offers Undo with the returned decision id", async () => {
    renderUi();
    const panel = await screen.findByTestId("product-panel");
    await within(panel).findByText("Paracetamol");
    fireEvent.click(within(panel).getByRole("button", { name: "Edit" }));
    const dialog = await screen.findByRole("dialog", { name: /edit panadol/i });
    fireEvent.change(within(dialog).getByLabelText("Ingredient"), { target: { value: "Acetaminophen" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mutations()).toHaveLength(1));
    expect(mutations()[0][0]).toBe("admin/catalog/families/fam-1");
    expect(mutations()[0][1]).toEqual({ method: "PATCH", body: { field: "generic_name", value: "Acetaminophen" } });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Saved as You", expect.anything()));
    const undo = undoAction();
    expect(undo.label).toBe("Undo");
    undo.onClick();
    await waitFor(() => expect(mutations()).toHaveLength(2));
    expect(mutations()[1][0]).toBe("admin/catalog/decisions/dec-77");
    expect(mutations()[1][1]).toEqual({ method: "DELETE" });
  });

  it("edits a variant with PATCH variants/{id} and only its own fields", async () => {
    renderUi();
    const panel = await screen.findByTestId("product-panel");
    fireEvent.click(await within(panel).findByRole("button", { name: /edit variant 20 tablets/i }));
    const dialog = await screen.findByRole("dialog", { name: /edit variant/i });
    expect(within(dialog).queryByLabelText("Ingredient")).not.toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText("Barcode"), { target: { value: "7777" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mutations()).toHaveLength(1));
    expect(mutations()[0][0]).toBe("admin/catalog/variants/var-1");
    expect(mutations()[0][1]).toEqual({ method: "PATCH", body: { field: "barcode", value: "7777" } });
  });

  it("rejects a field that does not belong to the owner type", () => {
    expect(isOwnerField("variants", "brand")).toBe(false);
    expect(isOwnerField("families", "barcode")).toBe(false);
    expect(isOwnerField("families", "brand")).toBe(true);
    expect(isOwnerField("variants", "pack_size")).toBe(true);
  });

  it("shows fixed safe text, never the server text, when an edit is refused", async () => {
    state.failPatch = true;
    renderUi();
    const panel = await screen.findByTestId("product-panel");
    await within(panel).findByText("Paracetamol");
    fireEvent.click(within(panel).getByRole("button", { name: "Edit" }));
    const dialog = await screen.findByRole("dialog", { name: /edit panadol/i });
    fireEvent.change(within(dialog).getByLabelText("Strength"), { target: { value: "1g" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(String(vi.mocked(toast.error).mock.calls[0][0])).not.toMatch(/SQLSTATE|secret/);
  });

  it("archives only after confirmation and offers Undo", async () => {
    renderUi();
    const panel = await screen.findByTestId("product-panel");
    await within(panel).findByText("Paracetamol");
    fireEvent.click(within(panel).getByRole("button", { name: "Archive" }));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(mutations()).toHaveLength(0);
    fireEvent.click(within(panel).getByRole("button", { name: "Archive" }));
    const confirm = await screen.findByRole("dialog", { name: /archive panadol/i });
    fireEvent.click(within(confirm).getByRole("button", { name: "Archive" }));
    await waitFor(() => expect(mutations()).toHaveLength(1));
    expect(mutations()[0][0]).toBe("admin/catalog/families/fam-1/archive");
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Archived", expect.anything()));
    undoAction().onClick();
    await waitFor(() => expect(mutations()).toHaveLength(2));
    expect(mutations()[1][0]).toBe("admin/catalog/decisions/dec-77");
  });

  it("merges two variants of the same family after confirmation, with swap", async () => {
    renderUi();
    const panel = await screen.findByTestId("product-panel");
    await within(panel).findByText("Paracetamol");
    const mergeButton = within(panel).getByRole("button", { name: "Merge variants" });
    expect(mergeButton).toBeDisabled();
    fireEvent.click(within(panel).getByRole("checkbox", { name: /select variant 20 tablets/i }));
    expect(mergeButton).toBeDisabled();
    fireEvent.click(within(panel).getByRole("checkbox", { name: /select variant 10 tablets/i }));
    fireEvent.click(mergeButton);
    const dialog = await screen.findByRole("dialog", { name: /merge variants/i });
    expect(within(dialog).getByText(/20 tablets will be kept/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: /swap/i }));
    expect(within(dialog).getByText(/10 tablets will be kept/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Merge variants" }));
    await waitFor(() => expect(mutations()).toHaveLength(1));
    expect(mutations()[0][0]).toBe("admin/catalog/variants/merge");
    expect(mutations()[0][1]).toEqual({ method: "POST", body: { absorbed_id: "var-1", survivor_id: "var-2" } });
  });
});

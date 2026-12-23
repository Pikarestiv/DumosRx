import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import CatalogPage from "@/app/admin/products/page";
import { ProductPanel } from "@/app/admin/products/product-panel";
import { webApiClient } from "@/lib/api/client";
import { useAdminAuthStore } from "@/lib/store/use-admin-auth-store";
import { isOwnerField } from "@/lib/catalog-edit";
import type { CatalogFamilyDetail, CatalogFamilyRow, CatalogObservationRow } from "@/lib/types/admin-catalog";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const nav = vi.hoisted(() => ({
  url: "",
  listeners: new Set<() => void>(),
  replace(next: string) {
    nav.url = next.includes("?") ? next.slice(next.indexOf("?") + 1) : "";
    nav.listeners.forEach((l) => l());
  },
}));

vi.mock("next/navigation", async () => {
  const React = await import("react");
  return {
    useSearchParams: () => {
      const s = React.useSyncExternalStore(
        (cb) => {
          nav.listeners.add(cb);
          return () => nav.listeners.delete(cb);
        },
        () => nav.url,
        () => nav.url,
      );
      return new URLSearchParams(s);
    },
    useRouter: () => ({ replace: (u: string) => nav.replace(u), push: (u: string) => nav.replace(u) }),
    usePathname: () => "/admin/products",
  };
});

const field = (value: string | null, source: string | null, state = "resolved", values: unknown[] = []) => ({ state, value, source, values });

const detail = (over: Partial<CatalogFamilyDetail> = {}): CatalogFamilyDetail =>
  ({
    id: "fam-1",
    status: "active",
    merged_into_id: null,
    survivor_id: null,
    fields: {
      brand: field("Panadol", "NAFDAC"),
      generic_name: field("Paracetamol", "Store"),
      strength: field(null, null, "unresolved", [
        { value: "500mg", source: "Store", source_ref: "Store scan", stores: 3 },
        { value: "650mg", source: "Suggestions", source_ref: null, stores: 1 },
      ]),
      dosage_form: field("Tablet", "You"),
      manufacturer: field(null, null, "missing"),
      category: field("Analgesics", "NAFDAC"),
    },
    store_count: 4,
    variants: [
      { id: "var-1", pack_size: "20 tablets", barcode: "6001", nafdac_number: "A4-1", greenbook_product_id: null, registration_number: null, status: "active", store_count: 3, fields: {} },
      { id: "var-2", pack_size: "10 tablets", barcode: "6002", nafdac_number: null, greenbook_product_id: null, registration_number: null, status: "active", store_count: 1, fields: {} },
    ],
    store_differences: [
      {
        observation_id: "obs-9", store_id: "ab12cd34ef56", store_product_id: "sp-9", confidence: "possible",
        name: "Panadol 500", generic_name: "Paracetamol", strength: "500mg", dosage_form: "Tablet", pack_size: "24 tablets",
        barcode: "6009", nafdac_number: null, manufacturer: "GSK", candidate_family_ids: ["fam-1"], candidate_variant_ids: ["var-1"],
        differing_fields: ["pack_size"], variant_id: "var-1",
      },
    ],
    possible_matches: [],
    ...over,
  }) as CatalogFamilyDetail;

const row = (id: string, brand: string): CatalogFamilyRow => ({
  id, brand, generic_name: "Paracetamol", strength: "500mg", dosage_form: "Tablet", manufacturer: "Acme",
  category: "Analgesics", variant_count: 2, store_count: 4, status: "active",
  provenance: { brand: "NAFDAC", generic_name: null, strength: null, dosage_form: null, manufacturer: null, category: null },
  needs_review: false,
});

const match = (over: Partial<CatalogObservationRow> = {}): CatalogObservationRow => ({
  observation_id: "obs-1", store_id: "ab12cd34ef56", store_product_id: "sp-1", confidence: "conflict",
  name: "Panadol Extra", generic_name: "Paracetamol", strength: "500mg", dosage_form: "Tablet", pack_size: "24 tablets",
  barcode: "6009", nafdac_number: null, manufacturer: null, candidate_family_ids: ["fam-1"], candidate_variant_ids: ["var-1"],
  differing_fields: ["strength", "pack_size"], ...over,
});

const state = vi.hoisted(() => ({ matches: [] as unknown[], detail: null as unknown, list: [] as unknown[], failMerge: false, failPatch: false }));

const request = vi.spyOn(webApiClient, "request");
const mutations = () =>
  request.mock.calls.filter((c) => ((c[1] as { method?: string } | undefined)?.method ?? "GET") !== "GET");

function wire() {
  request.mockImplementation((url: string, init?: { method?: string; body?: unknown }) => {
    const method = init?.method ?? "GET";
    if (method !== "GET") {
      if (state.failPatch && init?.method === "PATCH") return Promise.reject({ response: { status: 422, data: { message: "SQLSTATE[23000] secret" } } });
      if (state.failMerge && url.includes("merge")) return Promise.reject({ response: { status: 422, data: { message: "SQLSTATE[23000] secret" } } });
      return Promise.resolve({ id: "dec-77", type: "x", target: "t", actor_id: "u1", reverted_at: null } as never);
    }
    if (url.includes("possible-matches")) {
      const rows = state.matches as CatalogObservationRow[];
      return Promise.resolve({ matches: { data: rows, current_page: 1, last_page: 1, total: rows.length }, counts: { possible: 2, conflict: 1, unmatched: 3 } } as never);
    }
    if (url.includes("missing-counts")) return Promise.resolve({ category: 0, barcode: 0, nafdac: 0, details: 0 } as never);
    if (url.includes("families/")) return Promise.resolve(state.detail as never);
    const rows = state.list as CatalogFamilyRow[];
    return Promise.resolve({ data: rows, current_page: 1, last_page: 1, total: rows.length } as never);
  });
}

const asRole = (role: string) =>
  useAdminAuthStore.setState({ user: { id: "u1", email: "a@b.c", first_name: "A", last_name: "B", role } });

function renderUi(ui: React.ReactElement = <CatalogPage />) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

const undoAction = () => {
  const options = vi.mocked(toast.success).mock.calls.at(-1)?.[1] as { action: { label: string; onClick: () => void } };
  return options.action;
};

describe("catalog detail panel", () => {
  beforeEach(() => {
    request.mockReset();
    vi.mocked(toast.success).mockReset();
    vi.mocked(toast.error).mockReset();
    nav.url = "family=fam-1";
    state.detail = detail();
    state.list = [row("fam-1", "Panadol"), row("fam-2", "Panadol Extra")];
    state.matches = [];
    state.failMerge = false;
    state.failPatch = false;
    asRole("super_admin");
    wire();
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

  it("lists variants with store counts and per-store differences without prices or store names", async () => {
    const payload = detail();
    expect(Object.keys(payload.store_differences[0]).sort()).toEqual(
      ["barcode", "candidate_family_ids", "candidate_variant_ids", "confidence", "differing_fields", "dosage_form", "generic_name", "manufacturer", "name", "nafdac_number", "observation_id", "pack_size", "store_id", "store_product_id", "strength", "variant_id"].sort(),
    );
    renderUi();
    const panel = await screen.findByTestId("product-panel");
    const variants = await within(panel).findByRole("table");
    expect(within(variants).getByText("20 tablets")).toBeInTheDocument();
    expect(within(variants).getByText("6002")).toBeInTheDocument();
    expect(within(panel).getByText(/carried by 4 stores/i)).toBeInTheDocument();
    const differences = within(panel).getByRole("list", { name: /store differences/i });
    expect(within(differences).getByText(/Store ab12…: differs in pack size/)).toBeInTheDocument();
    expect(within(differences).getByText(/Panadol 500 · 500mg · Tablet · 24 tablets · 6009/)).toBeInTheDocument();
    expect(panel.textContent).not.toMatch(/[$£€₦]|price|cost|stock|ab12cd34ef56/i);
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

describe("catalog merge selection", () => {
  beforeEach(() => {
    request.mockReset();
    vi.mocked(toast.success).mockReset();
    vi.mocked(toast.error).mockReset();
    nav.url = "";
    state.list = [row("fam-1", "Panadol"), row("fam-2", "Panadol Extra"), row("fam-3", "Febrol")];
    state.matches = [];
    state.failMerge = false;
    state.failPatch = false;
    asRole("super_admin");
    wire();
  });

  const selectRows = async (...names: string[]) => {
    const table = await screen.findByRole("table");
    for (const name of names) fireEvent.click(within(table).getByRole("checkbox", { name: `Select ${name}` }));
  };

  it("needs exactly two families, lets you swap the survivor, and offers Undo", async () => {
    renderUi();
    await selectRows("Panadol");
    const bar = await screen.findByRole("region", { name: /selection/i });
    expect(within(bar).getByRole("button", { name: "Merge families" })).toBeDisabled();
    await selectRows("Panadol Extra", "Febrol");
    expect(within(bar).getByRole("button", { name: "Merge families" })).toBeDisabled();
    await selectRows("Febrol");
    fireEvent.click(within(bar).getByRole("button", { name: "Merge families" }));
    const dialog = await screen.findByRole("dialog", { name: /merge families/i });
    expect(within(dialog).getByText(/Panadol will be kept/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: /swap/i }));
    expect(within(dialog).getByText(/Panadol Extra will be kept/)).toBeInTheDocument();
    expect(mutations()).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole("button", { name: "Merge families" }));
    await waitFor(() => expect(mutations()).toHaveLength(1));
    expect(mutations()[0][0]).toBe("admin/catalog/families/merge");
    expect(mutations()[0][1]).toEqual({ method: "POST", body: { absorbed_id: "fam-1", survivor_id: "fam-2" } });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Merged", expect.anything()));
    undoAction().onClick();
    await waitFor(() => expect(mutations()).toHaveLength(2));
    expect(mutations()[1][0]).toBe("admin/catalog/decisions/dec-77");
  });

  it("shows a fixed message, never the server text, when the merge is rejected with 422", async () => {
    state.failMerge = true;
    renderUi();
    await selectRows("Panadol", "Febrol");
    fireEvent.click(await screen.findByRole("button", { name: "Merge families" }));
    const dialog = await screen.findByRole("dialog", { name: /merge families/i });
    fireEvent.click(within(dialog).getByRole("button", { name: "Merge families" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("This merge can't be applied right now."));
  });

  it("clicking a checkbox does not open the panel", async () => {
    renderUi();
    await selectRows("Panadol");
    expect(nav.url).not.toContain("family");
  });
});

describe("possible matches tab", () => {
  beforeEach(() => {
    request.mockReset();
    vi.mocked(toast.success).mockReset();
    nav.url = "tab=matches";
    state.list = [];
    state.detail = detail();
    state.matches = [match()];
    asRole("super_admin");
    wire();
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

  it("shows identity fields, candidate name and differing fields without prices or store names", async () => {
    renderUi();
    const list = await screen.findByRole("list", { name: /possible matches/i });
    expect(within(list).getByText("Panadol Extra")).toBeInTheDocument();
    expect(within(list).getByText(/500mg · Tablet · 24 tablets · 6009/)).toBeInTheDocument();
    expect(within(list).getByText(/Store ab12…/)).toBeInTheDocument();
    expect(await within(list).findByText(/Panadol · 20 tablets/)).toBeInTheDocument();
    expect(within(list).getByText("Different: strength, pack size")).toBeInTheDocument();
    expect(list.textContent).not.toMatch(/[$£€₦]|price|cost|stock|ab12cd34ef56/i);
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
    renderUi();
    fireEvent.click(await screen.findByRole("button", { name: "Different: Panadol Extra" }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(mutations()).toHaveLength(1));
    expect(mutations()[0][1]).toEqual({
      method: "POST",
      body: { type: "different", a: { observation: { store_id: "ab12cd34ef56", store_product_id: "sp-1" } }, b: { variant_id: "var-1" } },
    });
    fireEvent.click(screen.getByRole("button", { name: "Ignore: Panadol Extra" }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(mutations()).toHaveLength(2));
    expect(mutations()[1][1]).toEqual({
      method: "POST",
      body: { type: "ignore", observation: { store_id: "ab12cd34ef56", store_product_id: "sp-1" } },
    });
  });

  it("asks which candidate when several exist before confirming", async () => {
    state.matches = [match({ candidate_variant_ids: ["var-1", "var-2"] })];
    renderUi();
    fireEvent.click(await screen.findByRole("button", { name: "Same: Panadol Extra" }));
    const chooser = await screen.findByRole("dialog", { name: /choose the variant/i });
    fireEvent.click(await within(chooser).findByRole("button", { name: /10 tablets/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(mutations()).toHaveLength(1));
    expect((mutations()[0][1] as { body: { variant_id: string } }).body.variant_id).toBe("var-2");
  });
});

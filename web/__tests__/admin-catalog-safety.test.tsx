import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import { EditDialog } from "@/app/admin/products/edit-dialog";
import { ProductPanel } from "@/app/admin/products/product-panel";
import { useCatalogActions } from "@/app/admin/products/use-catalog-actions";
import { asRole, detail, field, match, mutations, nav, renderUi, request, resetCatalogMocks, row, state } from "./helpers/admin-catalog";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("./helpers/nav-mock")).navigationMock());

const archivedDetail = () => detail({ status: "archived", archive_decision_id: "dec-arch" });
const mergedDetail = () => detail({ status: "merged", merged_into_id: "fam-2", survivor_id: "fam-2", merge_decision_id: "dec-merge" });

async function openPanel() {
  renderUi();
  const panel = await screen.findByTestId("product-panel");
  await within(panel).findByText("Paracetamol");
  return panel;
}

describe("undoing archive and merge from the panel", () => {
  beforeEach(() => {
    resetCatalogMocks();
    nav.url = "family=fam-1";
    state.list = [row("fam-1", "Panadol")];
  });

  it("unarchives through a confirmation by reverting the archive decision", async () => {
    state.detail = archivedDetail();
    const panel = await openPanel();
    fireEvent.click(within(panel).getByRole("button", { name: "Unarchive" }));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(mutations()).toHaveLength(0);
    fireEvent.click(within(panel).getByRole("button", { name: "Unarchive" }));
    const dialog = await screen.findByRole("dialog", { name: /unarchive panadol/i });
    fireEvent.click(within(dialog).getByRole("button", { name: "Unarchive" }));
    await waitFor(() => expect(mutations()).toHaveLength(1));
    expect(mutations()[0][0]).toBe("admin/catalog/decisions/dec-arch");
    expect(mutations()[0][1]).toEqual({ method: "DELETE" });
  });

  it("undoes a merge by reverting the merge decision and shows fixed text when the revert is refused", async () => {
    state.detail = mergedDetail();
    state.failRevert = true;
    const panel = await openPanel();
    fireEvent.click(within(panel).getByRole("button", { name: "Undo merge" }));
    const dialog = await screen.findByRole("dialog", { name: /undo this merge/i });
    fireEvent.click(within(dialog).getByRole("button", { name: "Undo merge" }));
    await waitFor(() => expect(mutations()).toHaveLength(1));
    expect(mutations()[0][0]).toBe("admin/catalog/decisions/dec-merge");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("This can't be undone right now. Undo the later change first."));
  });

  it("hides unarchive and undo merge from a lower role", async () => {
    asRole("agent");
    state.detail = archivedDetail();
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ProductPanel familyId="fam-1" onClose={() => {}} onOpenFamily={() => {}} />
      </QueryClientProvider>,
    );
    const panel = await screen.findByTestId("product-panel");
    await within(panel).findByText(/archived and hidden/i);
    expect(within(panel).queryByRole("button", { name: /unarchive|undo merge/i })).not.toBeInTheDocument();
  });

  it("archives and unarchives a variant from the variants table", async () => {
    const base = detail();
    state.detail = detail({
      variants: [
        { ...base.variants[0], status: "archived", archive_decision_id: "dec-v" },
        base.variants[1],
      ],
    });
    const panel = await openPanel();
    fireEvent.click(within(panel).getByRole("button", { name: "Archive variant 10 tablets" }));
    const archive = await screen.findByRole("dialog", { name: /archive variant/i });
    fireEvent.click(within(archive).getByRole("button", { name: "Archive" }));
    await waitFor(() => expect(mutations()).toHaveLength(1));
    expect(mutations()[0][0]).toBe("admin/catalog/variants/var-2/archive");
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Archived", expect.anything()));
    fireEvent.click(within(panel).getByRole("button", { name: "Unarchive variant 20 tablets" }));
    const restore = await screen.findByRole("dialog", { name: /unarchive variant/i });
    fireEvent.click(within(restore).getByRole("button", { name: "Unarchive" }));
    await waitFor(() => expect(mutations()).toHaveLength(2));
    expect(mutations()[1][0]).toBe("admin/catalog/decisions/dec-v");
  });

  it("keeps the Undo toast open for ten seconds", async () => {
    const panel = await openPanel();
    fireEvent.click(within(panel).getByRole("button", { name: "Archive" }));
    const dialog = await screen.findByRole("dialog", { name: /archive panadol/i });
    fireEvent.click(within(dialog).getByRole("button", { name: "Archive" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect((vi.mocked(toast.success).mock.calls[0][1] as { duration: number }).duration).toBe(10000);
  });
});

describe("one catalog change at a time", () => {
  beforeEach(() => {
    resetCatalogMocks();
    state.hold = true;
  });

  it("posts a decision once, disables the other buttons while it is in flight and hides the row buttons afterwards", async () => {
    nav.url = "tab=matches";
    state.matches = [match()];
    renderUi();
    const same = await screen.findByRole("button", { name: "Same: Panadol Extra" });
    fireEvent.click(same);
    fireEvent.click(await screen.findByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(mutations()).toHaveLength(1));
    expect(screen.getByRole("button", { name: "Ignore: Panadol Extra" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Same: Panadol Extra" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Ignore: Panadol Extra" }));
    expect(screen.queryByRole("button", { name: "Confirm" })).not.toBeInTheDocument();
    expect(mutations()).toHaveLength(1);
    await act(() => Promise.all(state.held.map((release) => release(null))));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Same: Panadol Extra" })).not.toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Ignore: Panadol Extra" })).not.toBeInTheDocument();
  });

  it("posts an archive once and locks the panel actions while it is in flight", async () => {
    nav.url = "family=fam-1";
    state.detail = detail();
    state.list = [row("fam-1", "Panadol")];
    const panel = await openPanel();
    fireEvent.click(within(panel).getByRole("button", { name: "Archive" }));
    fireEvent.click(within(await screen.findByRole("dialog", { name: /archive panadol/i })).getByRole("button", { name: "Archive" }));
    await waitFor(() => expect(mutations()).toHaveLength(1));
    expect(within(panel).getByRole("button", { name: "Archive" })).toBeDisabled();
    expect(within(panel).getByRole("button", { name: "Merge into another family" })).toBeDisabled();
    expect(within(panel).getByRole("button", { name: "Edit" })).toBeDisabled();
    expect(mutations()).toHaveLength(1);
  });

  it("posts a merge once and locks the selection bar while it is in flight", async () => {
    state.list = [row("fam-1", "Panadol"), row("fam-2", "Panadol Extra")];
    renderUi();
    const table = await screen.findByRole("table");
    fireEvent.click(within(table).getByRole("checkbox", { name: "Select Panadol" }));
    fireEvent.click(within(table).getByRole("checkbox", { name: "Select Panadol Extra" }));
    fireEvent.click(screen.getByRole("button", { name: "Merge families" }));
    fireEvent.click(within(await screen.findByRole("dialog", { name: /merge families/i })).getByRole("button", { name: "Merge families" }));
    await waitFor(() => expect(mutations()).toHaveLength(1));
    expect(screen.getByRole("button", { name: "Merge families" })).toBeDisabled();
    expect(mutations()).toHaveLength(1);
  });

  it("ignores a second call made while the first is still running", async () => {
    const client = new QueryClient();
    const { result } = renderHook(() => useCatalogActions(), {
      wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    });
    const calls: Array<Promise<boolean>> = [];
    act(() => {
      calls.push(result.current.archive({ target: "families", id: "fam-1" }), result.current.archive({ target: "families", id: "fam-1" }));
    });
    expect(await calls[1]).toBe(false);
    expect(mutations()).toHaveLength(1);
    await act(() => Promise.all(state.held.map((release) => release(null))));
    expect(await calls[0]).toBe(true);
  });
});

describe("edit dialog guards", () => {
  beforeEach(() => resetCatalogMocks());

  const open = (client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) =>
    render(
      <QueryClientProvider client={client}>
        <EditDialog target="families" id="fam-1" title="Edit Panadol" initial={{ brand: "Panadol", generic_name: "Paracetamol", strength: "500mg", dosage_form: "Tablet", category: "", manufacturer: "" }} onClose={() => {}} />
      </QueryClientProvider>,
    );

  it("starts a missing category empty without the placeholder and does not send it", async () => {
    state.detail = detail({ fields: { ...detail().fields, category: field("Uncategorised", null) } });
    nav.url = "family=fam-1";
    state.list = [row("fam-1", "Panadol")];
    const panel = await openPanel();
    fireEvent.click(within(panel).getByRole("button", { name: "Edit" }));
    const dialog = await screen.findByRole("dialog", { name: /edit panadol/i });
    expect(within(dialog).queryByText("Uncategorised")).not.toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText("Strength"), { target: { value: "1g" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mutations()).toHaveLength(1));
    expect((mutations()[0][1] as { body: { field: string } }).body.field).toBe("strength");
  });

  it("blocks clearing a field with a fixed message and sends nothing", () => {
    open();
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Ingredient"), { target: { value: "" } });
    expect(within(dialog).getByText("Ingredient can't be empty.")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Save" })).toBeDisabled();
    expect(mutations()).toHaveLength(0);
  });

  it("disables Save while a catalog detail refetch is in flight", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    void client.prefetchQuery({ queryKey: ["admin-catalog", "detail", "fam-1", "anon"], queryFn: () => new Promise(() => {}) });
    open(client);
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Strength"), { target: { value: "1g" } });
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Save" })).toBeDisabled());
  });
});

describe("possible matches tab and shell", () => {
  beforeEach(() => {
    resetCatalogMocks();
    state.hold = false;
  });

  it("labels candidates from the row and never fetches family details", async () => {
    nav.url = "tab=matches";
    state.matches = [match({ candidates: [{ variant_id: "var-1", family_id: "fam-1", family_name: "Panadol", pack_size: "20 tablets" }] })];
    renderUi();
    expect(await screen.findByText(/Panadol · 20 tablets/)).toBeInTheDocument();
    expect(request.mock.calls.some((call) => String(call[0]).includes("families/"))).toBe(false);
  });

  it("connects each tab to its panel and uses an 8 character store label", async () => {
    nav.url = "tab=matches";
    state.matches = [match()];
    renderUi();
    await screen.findByText(/Store ab12cd34…/);
    const tab = screen.getByRole("tab", { name: /possible matches/i });
    expect(document.getElementById(tab.getAttribute("aria-controls") ?? "")).not.toBeNull();
  });

  it("gives confirm dialogs the house surface", async () => {
    nav.url = "tab=matches";
    state.matches = [match()];
    renderUi();
    fireEvent.click(await screen.findByRole("button", { name: "Ignore: Panadol Extra" }));
    expect((await screen.findByRole("dialog")).className).toContain("bg-background/95");
  });
});

describe("merge into another family picker", () => {
  beforeEach(() => {
    resetCatalogMocks();
    nav.url = "family=fam-1";
    state.list = [row("fam-1", "Panadol"), row("fam-2", "Panadol Extra")];
  });
  afterEach(() => vi.useRealTimers());

  it("debounces the search into one list request", async () => {
    const panel = await openPanel();
    fireEvent.click(within(panel).getByRole("button", { name: "Merge into another family" }));
    const input = await screen.findByLabelText("Search families");
    await act(async () => {});
    const before = request.mock.calls.filter((c) => String(c[0]).includes("search=")).length;
    vi.useFakeTimers();
    for (const value of ["p", "pa", "pan"]) {
      fireEvent.change(input, { target: { value } });
      await act(() => vi.advanceTimersByTimeAsync(100));
    }
    expect(request.mock.calls.filter((c) => String(c[0]).includes("search=")).length).toBe(before);
    await act(() => vi.advanceTimersByTimeAsync(400));
    const searches = request.mock.calls.map((c) => String(c[0])).filter((u) => u.includes("search="));
    expect(searches).toHaveLength(before + 1);
    expect(searches.at(-1)).toContain("search=pan");
  });
});

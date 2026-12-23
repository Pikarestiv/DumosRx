import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import { ProductPanel } from "@/app/admin/products/product-panel";
import { useCatalogActions } from "@/app/admin/products/use-catalog-actions";
import { asRole, detail, mutations, nav, renderUi, resetCatalogMocks, row, state } from "./helpers/admin-catalog";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("./helpers/nav-mock")).navigationMock());

async function openPanel() {
  renderUi();
  const panel = await screen.findByTestId("product-panel");
  await within(panel).findByText("Paracetamol");
  return panel;
}

describe("panel banner with the real survivor_id shape", () => {
  beforeEach(() => {
    resetCatalogMocks();
    vi.mocked(toast.info).mockReset();
    nav.url = "family=fam-1";
    state.list = [row("fam-1", "Panadol")];
  });

  it("shows no banner for an active family whose survivor_id is its own id", async () => {
    state.detail = detail({ survivor_id: "fam-1", merged_into_id: null });
    const panel = await openPanel();
    expect(within(panel).queryByRole("status")).not.toBeInTheDocument();
    expect(within(panel).queryByText(/merged into another/i)).not.toBeInTheDocument();
  });

  it("shows Unarchive wired to the archive decision for an archived family", async () => {
    state.detail = detail({ status: "archived", survivor_id: "fam-1", archive_decision_id: "dec-arch" });
    const panel = await openPanel();
    expect(within(panel).getByText(/archived and hidden/i)).toBeInTheDocument();
    expect(within(panel).queryByText(/merged into another/i)).not.toBeInTheDocument();
    fireEvent.click(within(panel).getByRole("button", { name: "Unarchive" }));
    fireEvent.click(within(await screen.findByRole("dialog", { name: /unarchive panadol/i })).getByRole("button", { name: "Unarchive" }));
    await waitFor(() => expect(mutations()).toHaveLength(1));
    expect(mutations()[0][0]).toBe("admin/catalog/decisions/dec-arch");
  });

  it("links a merged family to the real survivor and wires Undo merge to the merge decision", async () => {
    state.detail = detail({ status: "merged", merged_into_id: "fam-2", survivor_id: "fam-3", merge_decision_id: "dec-merge" });
    const panel = await openPanel();
    fireEvent.click(within(panel).getByRole("button", { name: "Undo merge" }));
    fireEvent.click(within(await screen.findByRole("dialog", { name: /undo this merge/i })).getByRole("button", { name: "Undo merge" }));
    await waitFor(() => expect(mutations()).toHaveLength(1));
    expect(mutations()[0][0]).toBe("admin/catalog/decisions/dec-merge");
    fireEvent.click(within(panel).getByRole("button", { name: /open the surviving family/i }));
    expect(nav.url).toContain("family=fam-3");
  });
});

describe("merged variants", () => {
  beforeEach(() => {
    resetCatalogMocks();
    nav.url = "family=fam-1";
    state.list = [row("fam-1", "Panadol")];
    state.detail = detail({
      merged_variants: [
        { id: "var-9", pack_size: "36 tablets", merged_into_id: "var-1", merge_decision_id: "dec-mv" },
        { id: "var-8", pack_size: "48 tablets", merged_into_id: "var-1", merge_decision_id: null },
      ],
    });
  });

  it("offers Undo merge for a merged variant behind a confirmation and shows fixed text when refused", async () => {
    state.failRevert = true;
    const panel = await openPanel();
    expect(within(panel).queryByRole("button", { name: /undo merge of variant 48 tablets/i })).not.toBeInTheDocument();
    fireEvent.click(within(panel).getByRole("button", { name: "Undo merge of variant 36 tablets" }));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(mutations()).toHaveLength(0);
    fireEvent.click(within(panel).getByRole("button", { name: "Undo merge of variant 36 tablets" }));
    fireEvent.click(within(await screen.findByRole("dialog", { name: /undo merge of variant 36 tablets/i })).getByRole("button", { name: "Undo merge" }));
    await waitFor(() => expect(mutations()).toHaveLength(1));
    expect(mutations()[0][0]).toBe("admin/catalog/decisions/dec-mv");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("This can't be undone right now. Undo the later change first."));
  });

  it("hides the merged variant rows from a lower role", async () => {
    asRole("agent");
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ProductPanel familyId="fam-1" onClose={() => {}} onOpenFamily={() => {}} />
      </QueryClientProvider>,
    );
    const panel = await screen.findByTestId("product-panel");
    await within(panel).findByText("Paracetamol");
    expect(within(panel).queryByRole("button", { name: /undo merge/i })).not.toBeInTheDocument();
  });
});

describe("undo while another change is saving", () => {
  beforeEach(() => {
    resetCatalogMocks();
    vi.mocked(toast.info).mockReset();
  });

  it("tells the user, posts nothing, keeps Undo available and works once the change is saved", async () => {
    const client = new QueryClient();
    const { result } = renderHook(() => useCatalogActions(), {
      wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    });
    await act(() => result.current.archive({ target: "families", id: "fam-1" }));
    const firstUndo = (vi.mocked(toast.success).mock.calls.at(-1)?.[1] as unknown as { action: { onClick: () => void } }).action;
    state.hold = true;
    const calls: Array<Promise<boolean>> = [];
    act(() => {
      calls.push(result.current.archive({ target: "families", id: "fam-2" }));
    });
    await waitFor(() => expect(mutations()).toHaveLength(2));

    act(() => firstUndo.onClick());
    expect(toast.info).toHaveBeenCalledWith("Another change is still saving. Try again in a moment.", expect.objectContaining({ id: expect.any(String) }));
    expect(mutations()).toHaveLength(2);
    const reshown = (vi.mocked(toast.success).mock.calls.at(-1)?.[1] as unknown as { action: { label: string; onClick: () => void } }).action;
    expect(reshown.label).toBe("Undo");

    await act(() => Promise.all(state.held.map((release) => release(null))));
    await act(() => calls[0]);
    state.hold = false;
    act(() => reshown.onClick());
    await waitFor(() => expect(mutations()).toHaveLength(3));
    expect(mutations()[2][0]).toBe("admin/catalog/decisions/dec-77");
  });
});

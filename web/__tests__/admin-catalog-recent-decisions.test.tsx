import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { asRole, mutations, nav, recentEntry, renderUi, request, resetCatalogMocks, state } from "./helpers/admin-catalog";
import { parseCatalogFilters, parseDecisionsPage } from "@/lib/catalog-filters";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("./helpers/nav-mock")).navigationMock());

const BATCH = "7c1f0a52-2f4b-4c9e-9a53-6d1b6f0c8a11";
const SINGLE = "3b9d4f6e-1c2a-4e8b-8f7d-5a6c9b0e1d22";

const single = (over = {}) =>
  recentEntry({ key: SINGLE, kind: "single", batch_id: null, decision_ids: [SINGLE], action: "archive", count: 1, summary: { items: [{ label: "Panadol" }], more: 0 }, ...over });

const open = async () => {
  nav.url = "tab=decisions";
  const user = userEvent.setup();
  renderUi();
  await screen.findByRole("list", { name: "Recent decisions" });
  return user;
};

const confirmUndo = async (user: ReturnType<typeof userEvent.setup>, name: RegExp) => {
  await user.click(await screen.findByRole("button", { name }));
  await user.click(await within(await screen.findByRole("dialog")).findByRole("button", { name: "Undo" }));
};

describe("recent decisions tab", () => {
  beforeEach(() => {
    Element.prototype.hasPointerCapture = Element.prototype.hasPointerCapture || (() => false);
    Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || (() => {});
    resetCatalogMocks();
    state.recent = [recentEntry(), single()];
    state.batch = { batch_id: BATCH, reverted: 2, already_reverted: 0 };
  });

  it("is a third tab and requests the list with page and per_page", async () => {
    await open();
    expect(screen.getByRole("tab", { name: "Recent decisions" })).toHaveAttribute("aria-selected", "true");
    const urls = request.mock.calls.map((c) => String(c[0])).filter((u) => u.includes("decisions/recent"));
    expect(urls[0]).toBe("admin/catalog/decisions/recent?page=1&per_page=50");
  });

  it("renders plain words, up to three labels with the remainder, who and when", async () => {
    state.recent = [recentEntry({ count: 5, action: "ignore", summary: { items: [{ label: "a (S)" }, { label: "b (S)" }, { label: "c (S)" }], more: 2 } }), single()];
    await open();
    expect(screen.getByText("Ignored 5 store products")).toBeInTheDocument();
    expect(screen.getByText(/a \(S\), b \(S\), c \(S\) \+2 more/)).toBeInTheDocument();
    expect(screen.getAllByText(/Ada Admin/)[0].textContent).toMatch(/Ada Admin · \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/);
    expect(screen.getByText("Archived a catalog entry")).toBeInTheDocument();
    expect(screen.getAllByText("Active")).toHaveLength(2);
  });

  it("words every bulk action in plain language", async () => {
    state.recent = [
      recentEntry({ key: "k1", action: "keep_separate", count: 3 }),
      recentEntry({ key: "k2", action: "confirm", count: 5 }),
      recentEntry({ key: "k3", action: "ignore", count: 1 }),
    ];
    await open();
    expect(screen.getByText("Kept 3 store products as separate products")).toBeInTheDocument();
    expect(screen.getByText("Confirmed 5 matches")).toBeInTheDocument();
    expect(screen.getByText("Ignored 1 store product")).toBeInTheDocument();
  });

  it("shows the empty state", async () => {
    state.recent = [];
    nav.url = "tab=decisions";
    renderUi();
    expect(await screen.findByText("No decisions yet.")).toBeInTheDocument();
  });

  it("shows a loading skeleton while the list is fetched", async () => {
    const original = request.getMockImplementation() as (url: string, init?: never) => never;
    request.mockImplementation((url: string, init?: unknown) => (String(url).includes("decisions/recent") ? new Promise(() => {}) : original(url, init as never)));
    nav.url = "tab=decisions";
    renderUi();
    expect(await screen.findByLabelText("Loading recent decisions")).toHaveAttribute("aria-busy", "true");
  });

  it("never renders a server message when the list fails", async () => {
    state.recentFail = true;
    nav.url = "tab=decisions";
    renderUi();
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/SQLSTATE|secret/);
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("undoes a batch with DELETE batches/{id} only after confirmation, then toasts Undone", async () => {
    const user = await open();
    await user.click(screen.getByRole("button", { name: /Undo: Ignored 2 store products/ }));
    expect(await screen.findByText("Undo this change?")).toBeInTheDocument();
    expect(mutations()).toHaveLength(0);
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(mutations()).toHaveLength(1));
    expect(mutations()[0]).toEqual([`admin/catalog/decisions/batches/${BATCH}`, { method: "DELETE" }]);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Undone"));
  });

  it("undoes a single entry with DELETE decisions/{id}", async () => {
    const user = await open();
    await confirmUndo(user, /Undo: Archived a catalog entry/);
    await waitFor(() => expect(mutations()).toHaveLength(1));
    expect(mutations()[0]).toEqual([`admin/catalog/decisions/${SINGLE}`, { method: "DELETE" }]);
  });

  it("posts nothing when the confirmation is cancelled", async () => {
    const user = await open();
    await user.click(screen.getByRole("button", { name: /Undo: Ignored 2 store products/ }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(mutations()).toHaveLength(0);
  });

  it("refetches the list after an undo", async () => {
    const user = await open();
    const before = request.mock.calls.filter((c) => String(c[0]).includes("decisions/recent")).length;
    await confirmUndo(user, /Undo: Ignored 2 store products/);
    await waitFor(() => expect(request.mock.calls.filter((c) => String(c[0]).includes("decisions/recent")).length).toBeGreaterThan(before));
  });

  it("sends one request when Undo is confirmed twice in the same tick", async () => {
    state.hold = true;
    const user = await open();
    await user.click(screen.getByRole("button", { name: /Undo: Ignored 2 store products/ }));
    const confirm = within(await screen.findByRole("dialog")).getByRole("button", { name: "Undo" });
    await user.dblClick(confirm);
    await waitFor(() => expect(mutations()).toHaveLength(1));
    state.held.forEach((release) => release(null));
  });

  it("greys reverted entries, labels them Undone and offers no Undo", async () => {
    state.recent = [recentEntry({ status: "reverted", can_undo: false, reverted_at: "2026-12-24T10:00:00.000000Z" })];
    await open();
    expect(screen.getByText("Undone")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Undo:/ })).not.toBeInTheDocument();
  });

  it("labels partly undone entries and still offers Undo", async () => {
    state.recent = [recentEntry({ status: "partly_reverted" })];
    await open();
    expect(screen.getByText("Partly undone")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Undo:/ })).toBeInTheDocument();
  });

  it("renders nothing for a role below super admin", () => {
    asRole("agent");
    nav.url = "tab=decisions";
    renderUi();
    expect(screen.queryByRole("tab", { name: "Recent decisions" })).not.toBeInTheDocument();
    expect(request.mock.calls.filter((c) => String(c[0]).includes("decisions/recent"))).toHaveLength(0);
  });

  describe("fixed error messages", () => {
    const fail = (status: number, data: unknown) => ({ reject: { response: { status, data } } });
    const leak = { message: "SQLSTATE[23000]: Integrity constraint violation secret", code: "x" };

    it.each([
      ["a stacked batch rejection", fail(422, leak), "This change can't be undone yet. Undo the newer related change first."],
      ["an already undone batch", fail(422, { message: "SQLSTATE secret", code: "batch_already_reverted" }), "Already undone."],
      ["a missing batch", fail(404, leak), "This change no longer exists."],
      ["any other failure", fail(500, leak), "Something went wrong. Please try again."],
    ])("maps %s to a fixed message", async (_name, outcome, message) => {
      state.batch = outcome;
      const user = await open();
      await confirmUndo(user, /Undo: Ignored 2 store products/);
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith(message));
      expect(JSON.stringify(vi.mocked(toast.error).mock.calls)).not.toMatch(/SQLSTATE|secret/);
      expect(document.body.textContent).not.toMatch(/SQLSTATE|secret/);
    });

    it("maps a single entry's 422 to the stacked message and its 404 to missing", async () => {
      const original = request.getMockImplementation() as (url: string, init?: never) => never;
      for (const [status, message] of [[422, "This change can't be undone yet. Undo the newer related change first."], [404, "This change no longer exists."]] as const) {
        vi.mocked(toast.error).mockReset();
        request.mockImplementation((url: string, init?: unknown) =>
          String(url).includes(`decisions/${SINGLE}`) ? Promise.reject({ response: { status, data: leak } }) : original(url, init as never));
        const user = await open();
        await confirmUndo(user, /Undo: Archived a catalog entry/);
        await waitFor(() => expect(toast.error).toHaveBeenCalledWith(message));
        document.body.innerHTML = "";
      }
    });
  });

  describe("pagination and URL state", () => {
    it("shows the shared page size selector and pager and moves with dpage", async () => {
      state.recentLastPage = 3;
      const user = await open();
      expect(screen.getByRole("combobox", { name: "Rows per page" })).toHaveTextContent("Show 50");
      await user.click(screen.getByRole("button", { name: /Next/ }));
      expect(nav.url).toContain("tab=decisions");
      expect(nav.url).toContain("dpage=2");
      await waitFor(() => expect(request.mock.calls.some((c) => String(c[0]).includes("decisions/recent?page=2"))).toBe(true));
    });

    it("sanitises hostile dpage and per_page values", () => {
      for (const bad of ["0", "-1", "abc", "1.5", "<script>", "999999999999", "2&dpage=9", "__proto__", ""]) {
        expect(parseDecisionsPage(new URLSearchParams({ dpage: bad }))).toBe(1);
      }
      expect(parseDecisionsPage(new URLSearchParams({ dpage: "4" }))).toBe(4);
      for (const bad of ["100", "abc", "-1", "0", "10.5", "<script>"]) {
        expect(parseCatalogFilters(new URLSearchParams({ per_page: bad })).perPage).toBe(50);
      }
    });

    it("falls back to the catalog tab for a hostile tab value and uses a valid dpage", async () => {
      nav.url = "tab=%3Cscript%3E&dpage=99999999999";
      renderUi();
      expect(await screen.findByRole("tab", { name: "Catalog" })).toHaveAttribute("aria-selected", "true");
      nav.url = "tab=decisions&dpage=2&per_page=25";
      state.recentLastPage = 2;
      renderUi();
      await waitFor(() => expect(request.mock.calls.some((c) => String(c[0]) === "admin/catalog/decisions/recent?page=2&per_page=25")).toBe(true));
    });
  });
});

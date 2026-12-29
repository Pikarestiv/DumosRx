import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, within, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { PossibleMatches } from "@/app/admin/products/possible-matches";
import { asRole, match, mutations, nav, renderUi, request, resetCatalogMocks, state, undoAction } from "./helpers/admin-catalog";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("./helpers/nav-mock")).navigationMock());

const BATCH = "0b6f3f0e-6f5b-4a39-9a2f-3f1d6a7c9e11";
const names = ["Panadol Extra", "Febrol Plus", "Amoxil 500"];

const rows = () =>
  names.map((name, i) => match({ observation_id: `obs-${i}`, store_product_id: `sp-${i}`, name }));

const rowBox = (name: string) => screen.findByRole("checkbox", { name: `Select ${name}` });
const bar = () => screen.findByRole("region", { name: "Bulk actions" });

const selectAll = async () => fireEvent.click(await screen.findByRole("checkbox", { name: "Select page" }));
const ref = (i: number) => ({ store_id: "ab12cd34ef56", store_product_id: `sp-${i}` });

describe("bulk review decisions", () => {
  beforeEach(() => {
    Element.prototype.hasPointerCapture = Element.prototype.hasPointerCapture || (() => false);
    Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || (() => {});
    resetCatalogMocks();
    nav.url = "tab=matches";
    state.matches = rows();
    state.bulk = { batch_id: BATCH, applied: 3, skipped: [] };
    state.batch = { batch_id: BATCH, reverted: 3, already_reverted: 0 };
  });

  describe("selection", () => {
    it("selects single rows and the whole page, announcing the count", async () => {
      renderUi();
      fireEvent.click(await rowBox("Febrol Plus"));
      const region = await bar();
      expect(within(region).getByText("1 selected")).toHaveAttribute("aria-live", "polite");
      await selectAll();
      expect(within(await bar()).getByText("3 selected")).toBeInTheDocument();
      await selectAll();
      expect(screen.queryByRole("region", { name: "Bulk actions" })).not.toBeInTheDocument();
    });

    it("offers the four actions and never an ignore-all or every-page control", async () => {
      renderUi();
      await selectAll();
      const region = await bar();
      expect(within(region).getAllByRole("button").map((b) => b.textContent)).toEqual([
        "Confirm selected matches",
        "Keep as separate product",
        "Ignore selected",
        "Clear selection",
      ]);
      expect(screen.queryByRole("button", { name: /ignore all|all pages|every page|select all/i })).not.toBeInTheDocument();
      expect(screen.queryByRole("checkbox", { name: /all pages|every page/i })).not.toBeInTheDocument();
    });

    it("clears with Clear selection", async () => {
      renderUi();
      await selectAll();
      fireEvent.click(within(await bar()).getByRole("button", { name: "Clear selection" }));
      expect(screen.queryByRole("region", { name: "Bulk actions" })).not.toBeInTheDocument();
    });

    it("clears when the page changes", async () => {
      state.matchPages = 2;
      renderUi();
      await selectAll();
      fireEvent.click(await screen.findByRole("button", { name: "Next" }));
      await waitFor(() => expect(nav.url).toContain("mpage=2"));
      await waitFor(() => expect(screen.queryByRole("region", { name: "Bulk actions" })).not.toBeInTheDocument());
    });

    it("clears when the page size changes", async () => {
      const user = userEvent.setup();
      renderUi();
      await selectAll();
      await user.click(await screen.findByRole("combobox", { name: "Rows per page" }));
      await user.click(await screen.findByRole("option", { name: "Show 25" }));
      await waitFor(() => expect(nav.url).toContain("per_page=25"));
      await waitFor(() => expect(screen.queryByRole("region", { name: "Bulk actions" })).not.toBeInTheDocument());
    });

    it("clears when the tab changes", async () => {
      renderUi();
      await selectAll();
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Catalog" }));
      fireEvent.mouseDown(await screen.findByRole("tab", { name: /possible matches/i }));
      await screen.findByRole("checkbox", { name: "Select page" });
      expect(screen.queryByRole("region", { name: "Bulk actions" })).not.toBeInTheDocument();
    });

    it("clears after a successful action", async () => {
      renderUi();
      await selectAll();
      fireEvent.click(within(await bar()).getByRole("button", { name: "Ignore selected" }));
      fireEvent.click(await screen.findByRole("button", { name: "Confirm" }));
      await waitFor(() => expect(screen.queryByRole("region", { name: "Bulk actions" })).not.toBeInTheDocument());
    });
  });

  describe("actions", () => {
    const cases = [
      { button: "Ignore selected", title: "Ignore 3 selected store products?", text: /leave the review queue and stay out of the catalog\./, action: "ignore" },
      { button: "Confirm selected matches", title: "Confirm 3 matches?", text: /joins the single catalog entry it was matched with\. Rows with several candidates are skipped/, action: "confirm" },
      { button: "Keep as separate product", title: "Keep 3 store products as separate products?", text: /Each becomes its own catalog product/, action: "keep_separate" },
    ];

    it.each(cases)("$button states the count, then posts $action with the items in display order", async ({ button, title, text, action }) => {
      renderUi();
      await selectAll();
      fireEvent.click(within(await bar()).getByRole("button", { name: button }));
      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByText(title)).toBeInTheDocument();
      expect(within(dialog).getByText(text)).toBeInTheDocument();
      expect(dialog).toHaveTextContent("Rows that can't be changed this way are skipped and listed afterwards.");
      fireEvent.click(within(dialog).getByRole("button", { name: "Confirm" }));
      await waitFor(() => expect(mutations()).toHaveLength(1));
      expect(mutations()[0]).toEqual(["admin/catalog/decisions/bulk", { method: "POST", body: { action, items: [ref(0), ref(1), ref(2)] } }]);
    });

    it("posts only the selected rows, in the order shown", async () => {
      renderUi();
      fireEvent.click(await rowBox("Amoxil 500"));
      fireEvent.click(await rowBox("Panadol Extra"));
      fireEvent.click(within(await bar()).getByRole("button", { name: "Ignore selected" }));
      fireEvent.click(await screen.findByRole("button", { name: "Confirm" }));
      await waitFor(() => expect(mutations()).toHaveLength(1));
      expect(mutations()[0][1]).toEqual({ method: "POST", body: { action: "ignore", items: [ref(0), ref(2)] } });
    });

    it("posts nothing when the confirmation is cancelled and keeps the selection", async () => {
      renderUi();
      await selectAll();
      fireEvent.click(within(await bar()).getByRole("button", { name: "Ignore selected" }));
      fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
      expect(mutations()).toHaveLength(0);
      expect(within(await bar()).getByText("3 selected")).toBeInTheDocument();
    });

    it("posts once when Confirm is clicked twice", async () => {
      state.hold = true;
      renderUi();
      await selectAll();
      fireEvent.click(within(await bar()).getByRole("button", { name: "Ignore selected" }));
      const confirm = await screen.findByRole("button", { name: "Confirm" });
      fireEvent.click(confirm);
      fireEvent.click(confirm);
      await waitFor(() => expect(mutations()).toHaveLength(1));
      expect(mutations()).toHaveLength(1);
    });

    it("refreshes the review queue after applying", async () => {
      renderUi();
      await selectAll();
      const before = request.mock.calls.filter((c) => String(c[0]).includes("possible-matches")).length;
      fireEvent.click(within(await bar()).getByRole("button", { name: "Ignore selected" }));
      fireEvent.click(await screen.findByRole("button", { name: "Confirm" }));
      await waitFor(() => expect(request.mock.calls.filter((c) => String(c[0]).includes("possible-matches")).length).toBeGreaterThan(before));
    });

    it("keeps the per-row Same, Different and Ignore buttons working", async () => {
      renderUi();
      fireEvent.click(await screen.findByRole("button", { name: "Ignore: Febrol Plus" }));
      fireEvent.click(await screen.findByRole("button", { name: "Confirm" }));
      await waitFor(() => expect(mutations()).toHaveLength(1));
      expect(mutations()[0][0]).toBe("admin/catalog/decisions");
    });
  });

  describe("results", () => {
    const run = async () => {
      renderUi();
      await selectAll();
      fireEvent.click(within(await bar()).getByRole("button", { name: "Confirm selected matches" }));
      fireEvent.click(await screen.findByRole("button", { name: "Confirm" }));
    };

    it("reports applied and skipped counts in plain words and offers Undo", async () => {
      state.bulk = {
        batch_id: BATCH,
        applied: 1,
        skipped: [
          { ...ref(1), reason: "ambiguous_candidates" },
          { ...ref(2), reason: "already_grouped" },
        ],
      };
      await run();
      await waitFor(() => expect(toast.success).toHaveBeenCalled());
      const [message, options] = vi.mocked(toast.success).mock.calls[0] as [string, { description: string; action: { label: string; onClick: () => void } }];
      expect(message).toBe("Applied 1");
      expect(options.description).toBe("2 skipped (1 had several candidates, 1 already matched)");
      expect(options.action.label).toBe("Undo");
    });

    it("words an already separate row in plain language", async () => {
      state.bulk = { batch_id: BATCH, applied: 2, skipped: [{ ...ref(2), reason: "already_separate" }] };
      await run();
      await waitFor(() => expect(toast.success).toHaveBeenCalled());
      const options = vi.mocked(toast.success).mock.calls[0][1] as { description: string };
      expect(options.description).toBe("1 skipped (1 already kept separate)");
    });

    it("says nothing was applied and offers no Undo when the batch is empty", async () => {
      state.bulk = { batch_id: null, applied: 0, skipped: [0, 1, 2].map((i) => ({ ...ref(i), reason: "not_possible" })) };
      await run();
      await waitFor(() => expect(toast.info).toHaveBeenCalled());
      const [message, options] = vi.mocked(toast.info).mock.calls[0] as [string, { description: string; action?: unknown }];
      expect(message).toBe("Nothing was applied");
      expect(options.description).toBe("3 skipped (3 were not possible matches)");
      expect(options.action).toBeUndefined();
      expect(toast.success).not.toHaveBeenCalled();
    });

    it("shows a single line when nothing was skipped", async () => {
      await run();
      await waitFor(() => expect(toast.success).toHaveBeenCalled());
      const [message, options] = vi.mocked(toast.success).mock.calls[0] as [string, { description?: string }];
      expect(message).toBe("Applied 3");
      expect(options.description).toBeUndefined();
    });

    it("undoes the whole batch with one request and refreshes", async () => {
      await run();
      await waitFor(() => expect(toast.success).toHaveBeenCalled());
      const before = request.mock.calls.filter((c) => String(c[0]).includes("possible-matches")).length;
      undoAction().onClick();
      await waitFor(() => expect(mutations()).toHaveLength(2));
      expect(mutations()[1]).toEqual([`admin/catalog/decisions/batches/${BATCH}`, { method: "DELETE" }]);
      await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Undone: 3 changes reverted"));
      await waitFor(() => expect(request.mock.calls.filter((c) => String(c[0]).includes("possible-matches")).length).toBeGreaterThan(before));
    });

    it("sends one DELETE when Undo is clicked twice in the same tick", async () => {
      await run();
      await waitFor(() => expect(toast.success).toHaveBeenCalled());
      state.hold = true;
      undoAction().onClick();
      undoAction().onClick();
      await waitFor(() => expect(mutations()).toHaveLength(2));
      expect(mutations().filter((c) => c[0].includes("batches"))).toHaveLength(1);
    });

    it("refuses Undo while another change is saving and offers it again", async () => {
      await run();
      await waitFor(() => expect(toast.success).toHaveBeenCalled());
      state.hold = true;
      fireEvent.click(await screen.findByRole("button", { name: "Ignore: Panadol Extra" }));
      fireEvent.click(await screen.findByRole("button", { name: "Confirm" }));
      await waitFor(() => expect(mutations()).toHaveLength(2));
      undoAction().onClick();
      await waitFor(() => expect(toast.info).toHaveBeenCalledWith("Another change is still saving. Try again in a moment.", expect.anything()));
      expect(mutations()).toHaveLength(2);
    });

    it("explains an already reverted batch in fixed words", async () => {
      await run();
      await waitFor(() => expect(toast.success).toHaveBeenCalled());
      state.batch = { reject: { response: { status: 422, data: { message: "SQLSTATE[HY000] leak", code: "batch_already_reverted" } } } };
      undoAction().onClick();
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith("This batch was already undone."));
    });
  });

  describe("errors", () => {
    const failWith = async (status: number, data: Record<string, unknown>) => {
      state.bulk = { reject: { response: { status, data } } };
      renderUi();
      await selectAll();
      fireEvent.click(within(await bar()).getByRole("button", { name: "Ignore selected" }));
      fireEvent.click(await screen.findByRole("button", { name: "Confirm" }));
      await waitFor(() => expect(toast.error).toHaveBeenCalled());
      return vi.mocked(toast.error).mock.calls[0][0];
    };

    it.each([
      ["duplicate_items", "The same store product was selected twice. Clear the selection and try again."],
      ["unknown_observation", "One of the selected store products is no longer in the list. Refresh and try again."],
      ["unknown_variant", "The chosen catalog entry no longer exists. Refresh and try again."],
      ["invalid_item_count", "Select between 1 and 50 store products."],
    ])("maps %s to a fixed message", async (code, expected) => {
      expect(await failWith(422, { message: "SQLSTATE[23000] select * from store_products", code })).toBe(expected);
    });

    it("never renders server text for an unknown code", async () => {
      const shown = await failWith(422, { message: "SQLSTATE[23000]: Integrity constraint violation", code: "surprise" });
      expect(shown).toBe("That selection can't be applied. Check it and try again.");
      expect(document.body.textContent).not.toMatch(/SQLSTATE|Integrity/);
    });

    it("maps Laravel validation errors to a fixed message", async () => {
      expect(await failWith(422, { message: "The items field is required.", errors: { items: ["bad"] } })).toBe("That selection can't be applied. Check it and try again.");
    });

    it("maps server faults to a fixed message", async () => {
      expect(await failWith(500, { error: "SQLSTATE boom" })).toBe("Something went wrong. Please try again.");
      expect(document.body.textContent).not.toMatch(/SQLSTATE/);
    });

    it("keeps the selection after a failure so the admin can retry", async () => {
      await failWith(422, { message: "x", code: "duplicate_items" });
      expect(within(await bar()).getByText("3 selected")).toBeInTheDocument();
    });
  });

  describe("permissions", () => {
    it("shows no checkboxes or bulk buttons to a lower role", async () => {
      asRole("admin");
      renderUi(<PossibleMatches page={1} onPage={() => {}} perPage={50} onPerPage={() => {}} />);
      await screen.findByRole("list", { name: /possible matches/i });
      expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
      expect(screen.queryByRole("region", { name: "Bulk actions" })).not.toBeInTheDocument();
    });
  });
});

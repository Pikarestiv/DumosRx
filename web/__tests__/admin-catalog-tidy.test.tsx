import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, within, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { match, nav, renderUi, request, resetCatalogMocks, row, state } from "./helpers/admin-catalog";
import { parseMatchesPage } from "@/lib/catalog-filters";
import type { CatalogCandidate, CatalogFamilyRow } from "@/lib/types/admin-catalog";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("./helpers/nav-mock")).navigationMock());

const candidate = (n: number): CatalogCandidate => ({ variant_id: `var-${n}`, family_id: `fam-${n}`, family_name: `Family ${n}`, pack_size: `${n}0 tablets` });

const matchUrls = () => request.mock.calls.map((c) => String(c[0])).filter((u) => u.includes("possible-matches"));

describe("possible matches tidy-ups", () => {
  beforeEach(() => {
    Element.prototype.hasPointerCapture = Element.prototype.hasPointerCapture || (() => false);
    Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || (() => {});
    resetCatalogMocks();
    nav.url = "tab=matches";
    state.matches = [match()];
  });

  it("parses mpage safely", () => {
    for (const hostile of ["abc", "-1", "1e20", "<script>", "0", "100001", "", "9".repeat(30)]) {
      expect(parseMatchesPage(new URLSearchParams({ mpage: hostile }))).toBe(1);
    }
    expect(parseMatchesPage(new URLSearchParams({ mpage: "7" }))).toBe(7);
    expect(parseMatchesPage(new URLSearchParams())).toBe(1);
  });

  it("requests the page from mpage and falls back to page 1 for hostile values", async () => {
    nav.url = "tab=matches&mpage=2";
    state.matchPages = 3;
    const { unmount } = renderUi();
    await screen.findByText(/Page 2 of 3/);
    expect(matchUrls().some((u) => /page=2/.test(u))).toBe(true);
    unmount();
    for (const hostile of ["abc", "-1", "1e20", encodeURIComponent("<script>")]) {
      request.mockClear();
      nav.url = `tab=matches&mpage=${hostile}`;
      const view = renderUi();
      await screen.findByText(/Page 1 of 3/);
      expect(matchUrls().every((u) => /page=1(&|$)/.test(u))).toBe(true);
      view.unmount();
    }
  });

  it("writes the page into the URL on Next, omits it on page 1 and resets it when the page size changes", async () => {
    state.matchPages = 3;
    renderUi();
    fireEvent.click(await screen.findByRole("button", { name: /next/i }));
    await waitFor(() => expect(nav.url).toContain("mpage=2"));
    expect(nav.url).toContain("tab=matches");
    fireEvent.click(await screen.findByRole("button", { name: /previous/i }));
    await waitFor(() => expect(nav.url).not.toContain("mpage"));
    fireEvent.click(await screen.findByRole("button", { name: /next/i }));
    await waitFor(() => expect(nav.url).toContain("mpage=2"));
    const user = userEvent.setup();
    await user.click(screen.getByRole("combobox", { name: "Rows per page" }));
    await user.click(await screen.findByRole("option", { name: "Show 25" }));
    await waitFor(() => expect(nav.url).toContain("per_page=25"));
    expect(nav.url).not.toContain("mpage");
  });

  it("says products in the pager", async () => {
    renderUi();
    const pager = await screen.findByText(/Page 1 of 1/);
    expect(pager).toHaveTextContent("1 products");
    expect(pager).not.toHaveTextContent("families");
  });

  it("labels each identity value", async () => {
    renderUi();
    expect(await screen.findByText("Strength 500mg · Form Tablet · Pack 24 tablets · Barcode 6009")).toBeInTheDocument();
  });

  it("shows three candidates and expands the rest in place", async () => {
    state.matches = [match({ candidates: [1, 2, 3, 4, 5].map(candidate) })];
    renderUi();
    const list = await screen.findByRole("list", { name: /possible matches/i });
    const candidates = within(list).getByRole("group", { name: "Candidates" });
    expect(within(candidates).getAllByRole("listitem")).toHaveLength(3);
    expect(within(candidates).getByText("Family 3 · 30 tablets")).toBeInTheDocument();
    expect(within(candidates).queryByText(/Family 4/)).not.toBeInTheDocument();
    expect(list.textContent).not.toMatch(/ or /);
    const toggle = within(candidates).getByRole("button", { name: "Show 2 more candidates" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    toggle.focus();
    fireEvent.click(toggle);
    expect(within(candidates).getAllByRole("listitem")).toHaveLength(5);
    expect(within(candidates).getByText("Family 5 · 50 tablets")).toBeInTheDocument();
    const fewer = within(candidates).getByRole("button", { name: "Show fewer" });
    expect(fewer).toHaveAttribute("aria-expanded", "true");
    expect(fewer).toHaveFocus();
    fireEvent.click(fewer);
    expect(within(candidates).getAllByRole("listitem")).toHaveLength(3);
  });

  it("moves a stale mpage beyond the last page back to the last page and keeps the pager", async () => {
    nav.url = "tab=matches&mpage=9";
    state.matchPages = 2;
    renderUi();
    await waitFor(() => expect(nav.url).toContain("mpage=2"));
    expect(await screen.findByText("Panadol Extra")).toBeInTheDocument();
    expect(screen.getByText(/Page 2 of 2/)).toBeInTheDocument();
    expect(screen.queryByText("Nothing to review")).not.toBeInTheDocument();
  });

  it("shows no More button for three or fewer candidates", async () => {
    state.matches = [match({ candidates: [1, 2, 3].map(candidate) })];
    renderUi();
    const list = await screen.findByRole("list", { name: /possible matches/i });
    await within(list).findByText("Family 3 · 30 tablets");
    expect(within(list).queryByRole("button", { name: /more/ })).not.toBeInTheDocument();
  });
});

describe("catalog list provenance chips", () => {
  beforeEach(() => {
    resetCatalogMocks();
  });

  const sources = (over: Partial<CatalogFamilyRow["provenance"]>): CatalogFamilyRow["provenance"] => ({
    brand: "NAFDAC", generic_name: "NAFDAC", strength: "NAFDAC", dosage_form: "NAFDAC", manufacturer: "NAFDAC", category: "NAFDAC", ...over,
  });

  it("collapses identical sources into one chip", async () => {
    state.list = [{ ...row("fam-1", "Panadol"), provenance: sources({}) }];
    renderUi();
    const table = await screen.findByRole("table");
    expect(within(table).getByText("All from NAFDAC")).toBeInTheDocument();
    expect(within(table).queryByText("Ingredient")).not.toBeInTheDocument();
  });

  it("does not claim All from when some fields have no source", async () => {
    state.list = [{ ...row("fam-1", "Panadol"), provenance: sources({ strength: null, dosage_form: null, category: null }) }];
    renderUi();
    const table = await screen.findByRole("table");
    expect(within(table).queryByText(/All from/)).not.toBeInTheDocument();
    expect(within(table).getByText("Ingredient")).toBeInTheDocument();
  });

  it("keeps per-field chips when sources differ", async () => {
    state.list = [{ ...row("fam-1", "Panadol"), provenance: sources({ strength: "Store", category: null }) }];
    renderUi();
    const table = await screen.findByRole("table");
    expect(within(table).queryByText(/All from/)).not.toBeInTheDocument();
    expect(within(table).getByText("Strength")).toBeInTheDocument();
    expect(within(table).getAllByText("NAFDAC").length).toBeGreaterThan(1);
  });
});

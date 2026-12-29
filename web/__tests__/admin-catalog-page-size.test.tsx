import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { match, nav, renderUi, request, resetCatalogMocks, row, state } from "./helpers/admin-catalog";
import { catalogFiltersToParams, parseCatalogFilters } from "@/lib/catalog-filters";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("./helpers/nav-mock")).navigationMock());

const urls = (needle: string) => request.mock.calls.map((c) => String(c[0])).filter((u) => u.includes(needle));
const listUrls = () => urls("admin/catalog").filter((u) => !/missing-counts|possible-matches|data|runs|families/.test(u));

const choose = async (user: ReturnType<typeof userEvent.setup>, size: string) => {
  await user.click(await screen.findByRole("combobox", { name: "Rows per page" }));
  await user.click(await screen.findByRole("option", { name: `Show ${size}` }));
};

describe("catalog page size", () => {
  beforeEach(() => {
    Element.prototype.hasPointerCapture = Element.prototype.hasPointerCapture || (() => false);
    Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || (() => {});
    resetCatalogMocks();
    state.list = Array.from({ length: 10 }, (_, i) => row(`f${i}`, `Brand ${i}`));
    state.matches = [match(), match({ observation_id: "obs-2", store_product_id: "sp-2", name: "Febrol Plus" })];
  });

  it("offers 10, 25 and 50 on the catalog list and sends per_page only when it differs from 50", async () => {
    const user = userEvent.setup();
    renderUi();
    await screen.findAllByText("Brand 0");
    expect(listUrls().every((u) => !u.includes("per_page"))).toBe(true);
    expect(screen.getByRole("combobox", { name: "Rows per page" })).toHaveTextContent("Show 50");

    await choose(user, "25");

    expect(nav.url).toContain("per_page=25");
    await waitFor(() => expect(listUrls().some((u) => u.includes("per_page=25"))).toBe(true));
    expect(screen.getByRole("combobox", { name: "Rows per page" })).toHaveTextContent("Show 25");
    await user.click(screen.getByRole("combobox", { name: "Rows per page" }));
    expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual(["Show 10", "Show 25", "Show 50"]);
  });

  it("returns to page 1 when the size changes and drops per_page when set back to 50", async () => {
    nav.url = "page=3&per_page=10";
    const user = userEvent.setup();
    renderUi();
    await screen.findAllByText("Brand 0");

    await choose(user, "25");
    expect(nav.url).toContain("per_page=25");
    expect(nav.url).not.toContain("page=3");

    await choose(user, "50");
    expect(nav.url).not.toContain("per_page");
  });

  it("falls back to 50 for hostile per_page values in the URL", async () => {
    for (const bad of ["100", "abc", "-1", "0", "10.5", "<script>", "25&per_page=100", "__proto__"]) {
      expect(parseCatalogFilters(new URLSearchParams({ per_page: bad })).perPage).toBe(50);
    }
    expect(parseCatalogFilters(new URLSearchParams("per_page=10")).perPage).toBe(10);
    expect(catalogFiltersToParams(parseCatalogFilters(new URLSearchParams("per_page=100"))).toString()).toBe("");

    nav.url = "per_page=100";
    renderUi();
    await screen.findAllByText("Brand 0");
    expect(listUrls().every((u) => !u.includes("per_page"))).toBe(true);
    expect(screen.getByRole("combobox", { name: "Rows per page" })).toHaveTextContent("Show 50");
  });

  it("shows as many rows as the response carries", async () => {
    nav.url = "per_page=10";
    renderUi();
    await screen.findAllByText("Brand 0");
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(11);
  });

  it("offers the same selector on possible matches and sends per_page from the URL", async () => {
    nav.url = "tab=matches";
    const user = userEvent.setup();
    renderUi();
    await screen.findByRole("list", { name: /possible matches/i });
    expect(urls("possible-matches").every((u) => !u.includes("per_page"))).toBe(true);

    await choose(user, "10");

    expect(nav.url).toContain("per_page=10");
    expect(nav.url).toContain("tab=matches");
    await waitFor(() => expect(urls("possible-matches").some((u) => u.includes("per_page=10"))).toBe(true));
    const list = within(screen.getByRole("list", { name: /possible matches/i }));
    expect(list.getByText("Panadol Extra")).toBeInTheDocument();
    expect(list.getByText("Febrol Plus")).toBeInTheDocument();
  });
});

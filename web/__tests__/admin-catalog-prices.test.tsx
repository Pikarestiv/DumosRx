import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, within } from "@testing-library/react";
import { detail, match, nav, renderUi, resetCatalogMocks, row, state } from "./helpers/admin-catalog";
import type { CatalogPriceStat, CatalogStoreDifference } from "@/lib/types/admin-catalog";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("./helpers/nav-mock")).navigationMock());

const ngn: CatalogPriceStat = { currency: "NGN", min: "800.00", avg: "950.00", max: "1100.00", stores: 3 };
const kes: CatalogPriceStat = { currency: "KES", min: "120.00", avg: "150.50", max: "200.00", stores: 2 };

const storeRow = (over: Partial<CatalogStoreDifference>): CatalogStoreDifference => ({ ...detail().store_differences[0], ...over });

describe("catalog list prices", () => {
  beforeEach(() => {
    resetCatalogMocks();
  });

  it("shows one currency as the average with the range and the priced-store count", async () => {
    state.list = [{ ...row("fam-1", "Panadol"), price: [ngn] }];
    renderUi();
    const table = await screen.findByRole("table");
    expect(within(table).getByRole("columnheader", { name: "Avg price" })).toBeInTheDocument();
    expect(within(table).getByText("₦950")).toBeInTheDocument();
    expect(within(table).getByText("₦800 - ₦1,100")).toBeInTheDocument();
    expect(within(table).getByText("3 stores priced")).toBeInTheDocument();
  });

  it("omits the range when min equals max and the priced note when every store is priced", async () => {
    state.list = [{ ...row("fam-1", "Panadol"), store_count: 3, price: [{ ...ngn, min: "950.00", max: "950.00" }] }];
    renderUi();
    const table = await screen.findByRole("table");
    expect(within(table).getByText("₦950")).toBeInTheDocument();
    expect(within(table).queryByText(/₦950 - /)).not.toBeInTheDocument();
    expect(within(table).queryByText(/stores priced/)).not.toBeInTheDocument();
  });

  it("shows the first currency plus a count of the others with each currency listed for assistive tech", async () => {
    state.list = [{ ...row("fam-1", "Panadol"), price: [ngn, kes] }];
    renderUi();
    const table = await screen.findByRole("table");
    expect(within(table).getByText("₦950")).toBeInTheDocument();
    const more = within(table).getByRole("button", { name: /NGN.*₦950.*KES.*150\.50/ });
    expect(more).toHaveTextContent("+1 more currency");
  });

  it("labels an unpriced family on the mobile card as well", async () => {
    state.list = [{ ...row("fam-1", "Panadol"), price: [] }];
    renderUi();
    await screen.findByRole("table");
    expect(screen.getAllByLabelText("No prices yet")).toHaveLength(2);
  });

  it("labels an unpriced family", async () => {
    state.list = [{ ...row("fam-1", "Panadol"), price: [] }];
    renderUi();
    const table = await screen.findByRole("table");
    expect(within(table).getByLabelText("No prices yet")).toHaveTextContent("-");
  });
});

describe("catalog detail panel prices and store names", () => {
  beforeEach(() => {
    resetCatalogMocks();
    nav.url = "family=fam-1";
  });

  it("shows a Prices card per currency with the note", async () => {
    state.detail = detail({ price: [ngn, kes] });
    renderUi();
    const card = await screen.findByRole("region", { name: "Prices" });
    const naira = within(card).getByRole("group", { name: "NGN" });
    expect(within(naira).getByText("₦800")).toBeInTheDocument();
    expect(within(naira).getByText("₦950")).toBeInTheDocument();
    expect(within(naira).getByText("₦1,100")).toBeInTheDocument();
    expect(within(naira).getByText("3 stores")).toBeInTheDocument();
    expect(within(card).getByRole("group", { name: "KES" })).toHaveTextContent("2 stores");
    expect(card).toHaveTextContent("Selling price per base unit as each store sells it. Unpriced items are excluded.");
  });

  it("shows a bare number with no symbol when the store currency is unknown", async () => {
    state.detail = detail({ store_differences: [storeRow({ store_name: null, currency: null, selling_price: "950.00" })] });
    renderUi();
    const list = await screen.findByRole("list", { name: /store differences/i });
    expect(within(list).getByText("950")).toBeInTheDocument();
    expect(list.textContent).not.toMatch(/₦/);
  });

  it("says so when no store prices the family", async () => {
    state.detail = detail({ price: [] });
    renderUi();
    expect(await screen.findByText("No prices yet")).toBeInTheDocument();
  });

  it("lists store names with prices, No price for zero or null, and a Demo badge", async () => {
    state.detail = detail({
      store_differences: [
        storeRow({ observation_id: "o1", store_name: "Greenfield Pharmacy", selling_price: "950.00" }),
        storeRow({ observation_id: "o2", store_name: "Zero Store", selling_price: "0.00" }),
        storeRow({ observation_id: "o3", store_name: "Null Store", selling_price: null }),
        storeRow({ observation_id: "o4", store_name: "Demo Chemist", is_demo: true, selling_price: "100.00" }),
      ],
    });
    renderUi();
    const list = await screen.findByRole("list", { name: /store differences/i });
    const items = within(list).getAllByRole("listitem");
    expect(within(items[0]).getByText(/Greenfield Pharmacy/)).toBeInTheDocument();
    expect(within(items[0]).getByText("₦950")).toBeInTheDocument();
    expect(within(items[1]).getByText("No price")).toBeInTheDocument();
    expect(within(items[2]).getByText("No price")).toBeInTheDocument();
    const demo = within(items[3]).getByText("Demo");
    expect(demo).toHaveAttribute("title", expect.stringMatching(/excluded from the price/i));
    expect(within(items[0]).queryByText("Demo")).not.toBeInTheDocument();
    expect(list.textContent).not.toMatch(/ab12cd34|Store ab12/);
  });
});

describe("possible matches store name and price", () => {
  beforeEach(() => {
    resetCatalogMocks();
    nav.url = "tab=matches";
  });

  it("shows the store name and price, not an opaque id", async () => {
    state.matches = [match(), match({ observation_id: "obs-2", store_product_id: "sp-2", name: "Free item", selling_price: "0.00" })];
    renderUi();
    const list = await screen.findByRole("list", { name: /possible matches/i });
    const first = within(list).getByText("Panadol Extra").closest("li") as HTMLElement;
    const second = within(list).getByText("Free item").closest("li") as HTMLElement;
    expect(within(first).getByText("Greenfield Pharmacy")).toBeInTheDocument();
    expect(within(first).getByText("₦950")).toBeInTheDocument();
    expect(within(second).getByText("No price")).toBeInTheDocument();
    expect(list.textContent).not.toMatch(/Store ab12|ab12cd34/);
  });
});

describe("fixtures match the real API shapes", () => {
  it("carry no cost, stock or supplier keys", () => {
    const keys = (value: unknown): string[] =>
      value && typeof value === "object" ? Object.entries(value).flatMap(([k, v]) => [k, ...keys(v)]) : [];
    const all = [...keys(detail()), ...keys(row("a", "b")), ...keys(match())];
    expect(all.filter((key) => /cost|stock|supplier|quantity/i.test(key))).toEqual([]);
  });
});

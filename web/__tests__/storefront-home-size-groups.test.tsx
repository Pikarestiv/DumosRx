import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  usePathname: () => "/s/bistro",
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

import StorefrontPage from "@/app/s/[store_slug]/page";
import BranchRoute from "@/app/s/[store_slug]/[branch]/page";
import type { StorefrontData } from "@/lib/api/storefront-data";
import type { StorefrontProduct } from "@/lib/types/storefront";

const size = (id: string, strength: string, price: number, overrides: Partial<StorefrontProduct> = {}): StorefrontProduct => ({
  id,
  name: "Chilli Mixed Pizza",
  strength,
  selling_price: price,
  variant_group: "chilli mixed pizza",
  addons: [],
  ...overrides,
});
const dish = (sizes: StorefrontProduct[]): StorefrontProduct => ({ ...sizes[0], sizes });

const MINI = size("pz-mini", "Mini", 3000);
const LARGE = size("pz-large", "Large", 9000);
const JOLLOF: StorefrontProduct = { id: "jollof", name: "Jollof Rice", selling_price: 2500, variant_group: null };

const homeData = (products: StorefrontProduct[], product_count?: number): StorefrontData => ({
  store: { id: "s1", name: "Bistro", currency: "NGN", store_type: "restaurant" },
  storefront: { id: "f1", slug: "bistro", name: "Bistro", theme: "navy" },
  branches: [{ id: "s1", name: "Bistro", is_primary: true }],
  products,
  product_count,
});

const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
const livePage = (data: StorefrontProduct[]) => ({ data, meta: { current_page: 1, last_page: 1, total: data.length } });

function serve(built: StorefrontData, live: (ids: string[]) => StorefrontProduct[] | null = () => null) {
  const fetchMock = vi.fn((url: string) => {
    const parsed = new URL(String(url));
    if (!parsed.pathname.endsWith("/products")) return Promise.resolve(json(built));
    const rows = live((parsed.searchParams.get("ids") ?? "").split(","));
    return rows ? Promise.resolve(json(livePage(rows))) : new Promise<Response>(() => {});
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const region = () => screen.getByRole("region", { name: "Products" });
const chip = (label: string) => within(region()).getByRole("button", { name: new RegExp(`^${label}`) });
const params = Promise.resolve({ store_slug: "bistro" });

describe("storefront home page size groups", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.unstubAllGlobals());

  it("asks the server for dishes and renders one size-group card per dish beside plain product cards", async () => {
    const fetchMock = serve(homeData([dish([MINI, LARGE]), JOLLOF], 2));

    render(await StorefrontPage({ params }));

    expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/storefront\/bistro\?group=sizes$/);
    const titles = within(region()).getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(titles).toEqual(["Chilli Mixed Pizza", "Jollof Rice"]);
    expect(within(region()).getByRole("group", { name: "Size" })).toBeTruthy();
    expect(chip("Mini")).toBeTruthy();
    expect(chip("Large")).toBeTruthy();
    expect(within(region()).getByText("from ₦3,000")).toBeTruthy();
    expect(within(region()).getByRole("button", { name: "Add to cart: Jollof Rice" })).toBeTruthy();
  });

  it("counts dishes the way the shop does", async () => {
    serve(homeData([dish([MINI, LARGE]), JOLLOF], 2));

    render(await StorefrontPage({ params }));

    expect(within(region()).getByText("2 items")).toBeTruthy();
    expect(screen.getByRole("link", { name: /view all 2 products/i })).toBeTruthy();
  });

  it("falls back to one card per size when an older server returns a flat list", async () => {
    serve(homeData([MINI, LARGE, JOLLOF], 3));

    render(await StorefrontPage({ params }));

    expect(within(region()).queryByRole("group", { name: "Size" })).toBeNull();
    expect(within(region()).getAllByRole("button", { name: /^add to cart:/i })).toHaveLength(3);
    expect(within(region()).getByText("3 items")).toBeTruthy();
  });

  it("refreshes every size by id and merges live price and stock back into the dish without splitting it", async () => {
    const fetchMock = serve(homeData([dish([MINI, LARGE]), JOLLOF], 2), () => [
      { ...JOLLOF, stock_quantity: 9 },
      { ...LARGE, selling_price: 8000, stock_quantity: 4 },
      { ...MINI, stock_quantity: 0 },
    ]);

    render(await StorefrontPage({ params }));
    await within(region()).findByText("from ₦8,000");

    const asked = new URL(String(fetchMock.mock.calls[1][0])).searchParams.get("ids")?.split(",");
    expect(asked?.sort()).toEqual(["jollof", "pz-large", "pz-mini"]);
    const titles = within(region()).getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(titles).toEqual(["Chilli Mixed Pizza", "Jollof Rice"]);
    expect((chip("Mini") as HTMLButtonElement).disabled).toBe(true);
    expect((chip("Large") as HTMLButtonElement).disabled).toBe(false);
    expect(within(region()).getAllByRole("group", { name: "Size" })).toHaveLength(1);
    expect(within(region()).getByText("2 items")).toBeTruthy();
  });

  it("drops a size the live list no longer offers, and the dish only once none is left", async () => {
    const soup = dish([size("soup-s", "Small", 1000, { name: "Pepper Soup", variant_group: "pepper soup" }), size("soup-l", "Large", 2000, { name: "Pepper Soup", variant_group: "pepper soup" })]);
    serve(homeData([dish([MINI, LARGE]), soup], 2), () => [{ ...LARGE, stock_quantity: 9 }]);

    render(await StorefrontPage({ params }));
    await within(region()).findByText("from ₦9,000");

    expect(within(region()).queryByRole("button", { name: /^Mini/ })).toBeNull();
    expect(chip("Large")).toBeTruthy();
    expect(within(region()).queryByText("Pepper Soup")).toBeNull();
  });

  it("splits a refresh of more than a hundred ids into several requests and merges every answer", async () => {
    const dishes = Array.from({ length: 40 }, (_, d) =>
      dish(["S", "M", "L"].map((label, s) => size(`d${d}-${label}`, label, 1000 * (s + 1), { name: `Dish ${d}`, variant_group: `dish ${d}`, category: { name: d >= 33 ? "Soups" : "Mains" } }))),
    );
    const allSizes = dishes.flatMap((item) => item.sizes ?? []);
    const fetchMock = serve(homeData(dishes, 40), (ids) =>
      allSizes.filter((row) => ids.includes(row.id)).map((row) => ({ ...row, selling_price: Number(row.selling_price) / 2 })),
    );

    render(await StorefrontPage({ params }));
    await within(region()).findAllByText("from ₦500");

    const liveCalls = fetchMock.mock.calls.slice(1).map(([url]) => new URL(String(url)).searchParams.get("ids")?.split(",") ?? []);
    expect(liveCalls.map((ids) => ids.length)).toEqual([100, 20]);
    fireEvent.click(within(region()).getByRole("button", { name: "Soups" }));
    expect(within(region()).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Dish 33", "Dish 34", "Dish 35", "Dish 36", "Dish 37", "Dish 38", "Dish 39"]);
    expect(within(region()).getAllByText("from ₦500")).toHaveLength(7);
  });

  it("asks for dishes on a branch route as well", async () => {
    const fetchMock = serve(homeData([dish([MINI, LARGE])], 1));

    render(await BranchRoute({ params: Promise.resolve({ store_slug: "bistro", branch: "lekki" }) }));

    expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/storefront\/bistro\?branch=lekki&group=sizes$/);
    expect(within(region()).getByRole("group", { name: "Size" })).toBeTruthy();
  });
});

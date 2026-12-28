import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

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
import { FeaturedProducts } from "@/components/storefront/featured-products";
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

type LiveAnswer = StorefrontProduct[] | Response | Promise<Response> | null;

function serve(built: StorefrontData, live: (ids: string[]) => LiveAnswer = () => null) {
  const fetchMock = vi.fn((url: string) => {
    const parsed = new URL(String(url));
    if (!parsed.pathname.endsWith("/products")) return Promise.resolve(json(built));
    const answer = live((parsed.searchParams.get("ids") ?? "").split(","));
    if (answer === null) return new Promise<Response>(() => {});
    return Array.isArray(answer) ? Promise.resolve(json(livePage(answer))) : Promise.resolve(answer);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const liveIds = (fetchMock: ReturnType<typeof serve>) =>
  fetchMock.mock.calls.slice(1).map(([url]) => new URL(String(url)).searchParams.get("ids")?.split(",") ?? []);

const menu = (dishCount: number, sizesOf: (d: number) => number, category?: (d: number) => string) =>
  Array.from({ length: dishCount }, (_, d) =>
    dish(
      Array.from({ length: sizesOf(d) }, (_, s) =>
        size(`d${d}-s${s}`, `Size ${s}`, 1000 * (s + 1), { name: `Dish ${d}`, variant_group: `dish ${d}`, category: category ? { name: category(d) } : undefined }),
      ),
    ),
  );
const halfPrice = (rows: StorefrontProduct[]) => (ids: string[]) =>
  rows.filter((row) => ids.includes(row.id)).map((row) => ({ ...row, selling_price: Number(row.selling_price) / 2 }));

function deferred() {
  let resolve: (response: Response) => void = () => {};
  const promise = new Promise<Response>((done) => {
    resolve = done;
  });
  return { promise, resolve };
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

  it("refreshes only the dishes on show, and the rest once a category brings them into view", async () => {
    const dishes = menu(40, () => 3, (d) => (d >= 33 ? "Soups" : "Mains"));
    const fetchMock = serve(homeData(dishes, 40), halfPrice(dishes.flatMap((item) => item.sizes ?? [])));

    render(await StorefrontPage({ params }));
    await within(region()).findAllByText("from ₦500");

    expect(liveIds(fetchMock)).toEqual([dishes.slice(0, 9).flatMap((item) => (item.sizes ?? []).map((row) => row.id))]);
    fireEvent.click(within(region()).getByRole("button", { name: "Soups" }));
    await waitFor(() => expect(within(region()).getAllByText("from ₦500")).toHaveLength(7));

    expect(liveIds(fetchMock)[1]).toEqual(dishes.slice(33).flatMap((item) => (item.sizes ?? []).map((row) => row.id)));
    expect(within(region()).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Dish 33", "Dish 34", "Dish 35", "Dish 36", "Dish 37", "Dish 38", "Dish 39"]);
  });

  it("sends exactly a hundred ids in one request", async () => {
    const dishes = menu(10, () => 10);
    const fetchMock = serve(homeData(dishes, 10), halfPrice(dishes.flatMap((item) => item.sizes ?? [])));

    render(await StorefrontPage({ params }));
    await within(region()).findAllByText("from ₦500");

    expect(liveIds(fetchMock).map((ids) => ids.length)).toEqual([100]);
  });

  it("splits a hundred and one ids into two requests without splitting a dish", async () => {
    const dishes = menu(10, (d) => (d === 9 ? 11 : 10));
    const fetchMock = serve(homeData(dishes, 10), halfPrice(dishes.flatMap((item) => item.sizes ?? [])));

    render(await StorefrontPage({ params }));
    await waitFor(() => expect(within(region()).getAllByText("from ₦500")).toHaveLength(10));

    expect(liveIds(fetchMock).map((ids) => ids.length)).toEqual([90, 11]);
    expect(liveIds(fetchMock)[1].every((id) => id.startsWith("d9-"))).toBe(true);
  });

  it("keeps the build-time dish when its request fails, and applies the requests that succeeded", async () => {
    const dishes = menu(10, (d) => (d === 9 ? 11 : 10));
    const rows = dishes.flatMap((item) => item.sizes ?? []);
    serve(homeData(dishes, 10), (ids) => (ids[0].startsWith("d9-") ? Promise.reject(new TypeError("network")) : halfPrice(rows)(ids)));

    render(await StorefrontPage({ params }));
    await waitFor(() => expect(within(region()).getAllByText("from ₦500")).toHaveLength(9));

    expect(within(region()).getAllByText("from ₦1,000")).toHaveLength(1);
    expect(within(region()).getAllByRole("heading", { level: 3 })).toHaveLength(10);
  });

  it("treats a 429 from the rate limiter like any failed request", async () => {
    const dishes = menu(10, (d) => (d === 9 ? 11 : 10));
    const rows = dishes.flatMap((item) => item.sizes ?? []);
    serve(homeData(dishes, 10), (ids) => (ids[0].startsWith("d0-") ? new Response("Too Many Requests", { status: 429 }) : halfPrice(rows)(ids)));

    render(await StorefrontPage({ params }));
    await within(region()).findByText("from ₦500");

    expect(within(region()).getAllByText("from ₦1,000")).toHaveLength(9);
    expect(within(region()).getAllByRole("heading", { level: 3 })).toHaveLength(10);
  });

  it("keeps the chip a shopper picked when a refresh makes another size the cheapest", async () => {
    const answer = deferred();
    serve(homeData([dish([MINI, LARGE])], 1), () => answer.promise);

    render(await StorefrontPage({ params }));
    fireEvent.click(chip("Large"));
    await act(async () => {
      answer.resolve(json(livePage([{ ...MINI, selling_price: 3000 }, { ...LARGE, selling_price: 2000 }])));
      await answer.promise;
    });

    expect(chip("Large").getAttribute("aria-pressed")).toBe("true");
    expect(within(region()).getByText("₦2,000")).toBeTruthy();
  });

  it("ignores a price-on-request size that becomes the cheapest for the from price", async () => {
    serve(homeData([dish([MINI, LARGE])], 1), () => [{ ...MINI, selling_price: 0 }, { ...LARGE, stock_quantity: 9 }]);

    render(await StorefrontPage({ params }));
    await within(region()).findByText("from ₦9,000");

    expect((chip("Mini") as HTMLButtonElement).disabled).toBe(true);
    expect(chip("Mini").textContent).toContain("Price on request");
    expect((chip("Large") as HTMLButtonElement).disabled).toBe(false);
  });

  it("drops a late answer for a store the page has moved away from, keeping the new store's live data", async () => {
    const late = deferred();
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        String(url).includes("/storefront/bistro-two/")
          ? Promise.resolve(json(livePage([{ ...MINI, selling_price: 1500 }, { ...LARGE, selling_price: 2500 }])))
          : late.promise,
      ),
    );
    const props = { products: [dish([MINI, LARGE])], productCount: 1, storeType: "restaurant", currency: "NGN", catalogHref: "/s/bistro/catalog" };

    const view = render(<FeaturedProducts {...props} storeSlug="bistro" />);
    view.rerender(<FeaturedProducts {...props} storeSlug="bistro-two" />);
    await within(region()).findByText("from ₦1,500");
    await act(async () => {
      late.resolve(json(livePage([{ ...MINI, selling_price: 100 }, { ...LARGE, selling_price: 200 }])));
      await late.promise;
    });

    expect(within(region()).getByText("from ₦1,500")).toBeTruthy();
  });

  it("applies nothing from an answer that arrives after the page unmounts", async () => {
    const late = deferred();
    serve(homeData([]), () => late.promise);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});

    const view = render(<FeaturedProducts products={[dish([MINI, LARGE])]} productCount={1} storeSlug="bistro" catalogHref="/s/bistro/catalog" />);
    view.unmount();
    await act(async () => {
      late.resolve(json(livePage([MINI, LARGE])));
      await late.promise;
    });

    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  it("asks for dishes on a branch route as well", async () => {
    const fetchMock = serve(homeData([dish([MINI, LARGE])], 1));

    render(await BranchRoute({ params: Promise.resolve({ store_slug: "bistro", branch: "lekki" }) }));

    expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/storefront\/bistro\?branch=lekki&group=sizes$/);
    expect(within(region()).getByRole("group", { name: "Size" })).toBeTruthy();
  });
});

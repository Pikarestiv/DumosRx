import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { SizeGroupCard } from "@/components/storefront/size-group-card";
import { StorefrontCatalogView } from "@/components/storefront/storefront-catalog-view";
import type { PaginatedStorefrontProducts } from "@/lib/api/storefront-data";
import { useCartStore } from "@/lib/store/use-cart-store";
import type { StorefrontAddonOption, StorefrontProduct } from "@/lib/types/storefront";

const CHEESE: StorefrontAddonOption = {
  id: "addon-cheese",
  name: "extra cheese",
  selling_price: 500,
  effective_price: 700,
  is_available: true,
  in_stock: true,
  track_stock: false,
};

const size = (id: string, strength: string, price: number, overrides: Partial<StorefrontProduct> = {}): StorefrontProduct => ({
  id,
  name: "Chilli Mixed Pizza",
  strength,
  selling_price: price,
  variant_group: "chilli mixed pizza",
  in_stock: true,
  is_available: true,
  addons: [],
  ...overrides,
});

const dish = (sizes: StorefrontProduct[]): StorefrontProduct => ({ ...sizes[0], sizes });

const MINI = size("pz-mini", "Mini", 3000, { image_url: null });
const MEDIUM = size("pz-medium", "Medium", 6000, { image_url: "https://cdn.example/medium.jpg" });
const LARGE = size("pz-large", "Large", 9000, { addons: [CHEESE], image_url: "https://cdn.example/large.jpg" });

const cartLines = () => useCartStore.getState().carts.bistro ?? [];

function renderCard(product: StorefrontProduct = dish([MINI, MEDIUM, LARGE])) {
  return render(<SizeGroupCard product={product} storeSlug="bistro" storeType="restaurant" currency="NGN" />);
}

const chip = (label: string) => screen.getByRole("button", { name: label });
const addButton = () => screen.getByRole("button", { name: /add to cart/i });

describe("SizeGroupCard", () => {
  beforeEach(() => {
    useCartStore.setState({ carts: {} });
    window.localStorage.clear();
  });

  it("shows the group name, the first size photo, the lowest price as 'from' and a chip per size", () => {
    renderCard();

    expect(screen.getByRole("heading", { name: "Chilli Mixed Pizza" })).toBeTruthy();
    expect(screen.getByText("from ₦3,000")).toBeTruthy();
    expect(screen.getByRole("img").getAttribute("src")).toContain("medium.jpg");
    for (const label of ["Mini", "Medium", "Large"]) {
      expect(chip(label).getAttribute("aria-pressed")).toBe("false");
    }
  });

  it("shows the chosen size's price once a chip is chosen", () => {
    renderCard();

    fireEvent.click(chip("Medium"));

    expect(chip("Medium").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("₦6,000")).toBeTruthy();
    expect(screen.queryByText("from ₦3,000")).toBeNull();
  });

  it("adds a chosen size without add-ons straight to the cart under its own id and sized name", () => {
    renderCard();

    fireEvent.click(chip("Medium"));
    fireEvent.click(addButton());

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(cartLines()).toEqual([{ id: "pz-medium", name: "Chilli Mixed Pizza – Medium", price: 6000, quantity: 1 }]);
  });

  it("opens the add-on picker for a chosen size with add-ons, with that size fixed so only extras are picked", () => {
    renderCard();

    fireEvent.click(chip("Large"));
    fireEvent.click(addButton());

    const dialog = screen.getByRole("dialog");
    expect(within(dialog).queryByRole("radio")).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: /increase extra cheese/i }));
    fireEvent.click(within(dialog).getByRole("button", { name: /add to cart · ₦9,700/i }));

    expect(cartLines()).toHaveLength(1);
    expect(cartLines()[0]).toMatchObject({
      productId: "pz-large",
      name: "Chilli Mixed Pizza – Large",
      price: 9000,
      quantity: 1,
      addons: [{ productId: "addon-cheese", price: 700, perUnitQuantity: 1 }],
    });
  });

  it("opens a picker with sizes and add-ons and no size chosen when + is tapped before a chip, and requires a size", () => {
    renderCard();

    fireEvent.click(addButton());

    const dialog = screen.getByRole("dialog");
    const radios = within(dialog).getAllByRole("radio");
    expect(radios.map((radio) => radio.getAttribute("aria-checked"))).toEqual(["false", "false", "false"]);
    expect(within(dialog).getByText("₦9,000")).toBeTruthy();
    const confirm = within(dialog).getByRole("button", { name: "Choose a size" }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);

    fireEvent.click(within(dialog).getByRole("radio", { name: /large/i }));
    fireEvent.click(within(dialog).getByRole("button", { name: /increase extra cheese/i }));
    fireEvent.click(within(dialog).getByRole("button", { name: /increase quantity/i }));
    fireEvent.click(within(dialog).getByRole("button", { name: /add to cart · ₦19,400/i }));

    expect(cartLines()[0]).toMatchObject({
      productId: "pz-large",
      name: "Chilli Mixed Pizza – Large",
      price: 9000,
      quantity: 2,
      addons: [{ productId: "addon-cheese", perUnitQuantity: 1 }],
    });
  });

  it("opens the size picker when the card body is tapped and adds a size without extras as a plain line", () => {
    renderCard();

    fireEvent.click(screen.getByRole("heading", { name: "Chilli Mixed Pizza" }));

    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("radio", { name: /mini/i }));
    fireEvent.click(within(dialog).getByRole("button", { name: /add to cart · ₦3,000/i }));

    expect(cartLines()).toEqual([{ id: "pz-mini", name: "Chilli Mixed Pizza – Mini", price: 3000, quantity: 1 }]);
  });

  it("disables sold-out sizes, in the chips and in the picker", () => {
    renderCard(dish([MINI, { ...MEDIUM, is_available: false, in_stock: false }, LARGE]));

    expect((chip("Medium") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText("Sold out")).toBeNull();
    expect((addButton() as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(addButton());
    expect((within(screen.getByRole("dialog")).getByRole("radio", { name: /medium/i }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("shows the whole dish sold out only when every size is unavailable", () => {
    const out = { is_available: false, in_stock: false };
    renderCard(dish([{ ...MINI, ...out }, { ...MEDIUM, stock_quantity: 0, in_stock: false }, { ...LARGE, ...out }]));

    expect(screen.getByText("Sold out")).toBeTruthy();
    expect((addButton() as HTMLButtonElement).disabled).toBe(true);
    expect(["Mini", "Medium", "Large"].every((label) => (chip(label) as HTMLButtonElement).disabled)).toBe(true);
  });
});

describe("StorefrontCatalogView with size groups", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  const catalogPage: PaginatedStorefrontProducts = {
    data: [dish([MINI, MEDIUM, LARGE]), { id: "jollof", name: "Jollof Rice", selling_price: 2500, variant_group: null }],
    links: { first: null, last: null, prev: null, next: null },
    meta: { current_page: 1, from: 1, last_page: 1, path: "/products", per_page: 48, to: 2, total: 2 },
    categories: [],
  };

  beforeEach(() => {
    vi.useFakeTimers();
    window.history.replaceState({}, "", "/s/bistro/catalog/");
    localStorage.clear();
    useCartStore.setState({ carts: {} });
    fetchMock = vi.fn(() => Promise.resolve(new Response(JSON.stringify(catalogPage))));
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("asks for grouped sizes, renders one card per dish and leaves an ungrouped product's card as before", async () => {
    render(<StorefrontCatalogView storeSlug="bistro" currency="NGN" whatsapp={null} storeType="restaurant" initialData={catalogPage} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });

    expect(new URL(String(fetchMock.mock.calls[0][0])).searchParams.get("group")).toBe("sizes");
    expect(screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual(["Chilli Mixed Pizza", "Jollof Rice"]);
    expect(screen.queryByRole("button", { name: "Mini" })).toBeTruthy();
    expect(screen.getByText("₦2,500")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Add to cart: Jollof Rice" }));
    expect(cartLines()).toEqual([{ id: "jollof", name: "Jollof Rice", price: 2500, quantity: 1 }]);
  });
});

import type { StoreType } from "@/lib/constants/store-types";

type Terminology = Record<string, string>;

const AVAILABILITY: Terminology = {
  available: "Available",
  unavailable: "Unavailable",
  unavailable_toast: "{name} is unavailable right now",
  mark_available: "Mark available",
  mark_unavailable: "Mark unavailable",
};

const STOCK_MODES: Terminology = {
  stock_counted: "Counted in stock",
  stock_not_counted: "Not counted",
  stock_counted_hint: "Quantity goes down when you sell it.",
  stock_not_counted_hint: "No quantity is kept. You can still mark it sold out.",
};

const GENERAL: Terminology = {
  product: "Product",
  products: "Products",
  registration_number: "Reg. No",
  category: "Category",
  stock: "Stock",
  ...STOCK_MODES,
  ...AVAILABILITY,
};

const BY_TYPE = new Map<string, Terminology>([
  [
    "pharmacy",
    { product: "Product", products: "Products", registration_number: "NAFDAC Number", category: "Category", stock: "Stock Level", ...STOCK_MODES, ...AVAILABILITY },
  ],
  [
    "grocery",
    { product: "Item", products: "Items", registration_number: "Registration No.", category: "Department", stock: "Quantity", ...STOCK_MODES, ...AVAILABILITY },
  ],
  [
    "supermarket",
    { product: "Product", products: "Products", registration_number: "Reg. Number", category: "Aisle/Category", stock: "Stock", ...STOCK_MODES, ...AVAILABILITY },
  ],
  ["fashion", { ...GENERAL, stock_counted: "Ready-made", stock_not_counted: "Made to order" }],
  [
    "restaurant",
    {
      ...GENERAL,
      product: "Menu item",
      products: "Menu items",
      category: "Menu section",
      stock_counted: "Packaged or bottled",
      stock_not_counted: "Made fresh",
      unavailable: "Sold out",
      unavailable_toast: "{name} is sold out",
      mark_unavailable: "Mark sold out",
    },
  ],
]);

export function terminology(type: StoreType): Terminology {
  return BY_TYPE.get(type) ?? GENERAL;
}

import type { StoreType } from "@/lib/constants/store-types";

type Terminology = Record<string, string>;

const AVAILABILITY: Terminology = {
  available: "Available",
  unavailable: "Unavailable",
  unavailable_toast: "{name} is unavailable right now",
  mark_available: "Mark available",
  mark_unavailable: "Mark unavailable",
};

const GENERAL: Terminology = {
  product: "Product",
  products: "Products",
  registration_number: "Reg. No",
  category: "Category",
  stock: "Stock",
  ...AVAILABILITY,
};

const BY_TYPE = new Map<string, Terminology>([
  [
    "pharmacy",
    { product: "Product", products: "Products", registration_number: "NAFDAC Number", category: "Category", stock: "Stock Level", ...AVAILABILITY },
  ],
  [
    "grocery",
    { product: "Item", products: "Items", registration_number: "Registration No.", category: "Department", stock: "Quantity", ...AVAILABILITY },
  ],
  [
    "supermarket",
    { product: "Product", products: "Products", registration_number: "Reg. Number", category: "Aisle/Category", stock: "Stock", ...AVAILABILITY },
  ],
  [
    "restaurant",
    {
      ...GENERAL,
      product: "Menu item",
      products: "Menu items",
      category: "Menu section",
      unavailable: "Sold out",
      unavailable_toast: "{name} is sold out",
      mark_unavailable: "Mark sold out",
    },
  ],
]);

export function terminology(type: StoreType): Terminology {
  return BY_TYPE.get(type) ?? GENERAL;
}

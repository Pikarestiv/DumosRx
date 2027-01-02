import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { selectVisibleDidYouKnowTips } from "@/lib/constants/did-you-know-tips";
import type { Product } from "@/components/products/types";

const state = { storeType: "pharmacy", supportsDeviceTracking: false };

vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeType: state.storeType, storeProfile: { currency: "NGN" } }),
}));
vi.mock("@/lib/hooks/use-supports-device-tracking", () => ({
  useSupportsDeviceTracking: () => state.supportsDeviceTracking,
}));

import { ProductStockFields } from "@/components/products/product-stock-fields";

const product = (overrides: Partial<Product> = {}) =>
  ({ id: "p1", name: "Cetaphil", trackStock: true, stockQuantity: 0, reorderLevel: 3, unitTracking: null, ...overrides }) as unknown as Product;

const renderFields = (formData: Product) => render(<ProductStockFields formData={formData} onInputChange={vi.fn()} />);

describe("IMEI and serial tracking in the product form", () => {
  beforeEach(() => {
    state.storeType = "pharmacy";
    state.supportsDeviceTracking = false;
  });

  it("is not offered in a pharmacy, supermarket or restaurant", () => {
    for (const storeType of ["pharmacy", "supermarket", "restaurant", "beauty", "fashion"]) {
      state.storeType = storeType;
      const { unmount } = renderFields(product());
      expect(screen.queryByText("Track each unit"), storeType).toBeNull();
      expect(screen.queryByText("IMEI"), storeType).toBeNull();
      unmount();
    }
  });

  it("is offered in an electronics, general or other store", () => {
    for (const storeType of ["electronics", "general", "other"]) {
      state.storeType = storeType;
      const { unmount } = renderFields(product());
      expect(screen.queryByText("Track each unit"), storeType).not.toBeNull();
      unmount();
    }
  });

  it("is offered in any other store that already tracks devices", () => {
    state.supportsDeviceTracking = true;
    renderFields(product());
    expect(screen.queryByText("Track each unit")).not.toBeNull();
  });

  it("stays visible on a product that is already tracked so it can be turned off", () => {
    renderFields(product({ unitTracking: "imei" } as Partial<Product>));
    expect(screen.queryByText("Track each unit")).not.toBeNull();
  });
});

describe("the IMEI and serial tip", () => {
  const gates = {} as Parameters<typeof selectVisibleDidYouKnowTips>[0]["gates"];
  const tipIds = (storeType: string) =>
    selectVisibleDidYouKnowTips({ user: { role: "store_owner", id: "u1" }, permissionGroup: { permissions: [], userId: "u1" }, storeType, gates }).map((tip) => tip.id);

  it("reaches electronics, general and other stores and not a pharmacy", () => {
    for (const storeType of ["electronics", "general", "other"]) expect(tipIds(storeType)).toContain("track-devices-by-imei");
    for (const storeType of ["pharmacy", "supermarket", "restaurant"]) expect(tipIds(storeType)).not.toContain("track-devices-by-imei");
  });
});

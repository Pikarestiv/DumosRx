import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { StoreStorefrontTab } from "@/components/admin/stores/details/store-storefront-tab";
import { useAdminAuthStore } from "@/lib/store/use-admin-auth-store";
import type { AdminStoreDetail } from "@/lib/types/admin-store-detail";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));

vi.mock("@/lib/api/client", () => ({ webApiClient: { request } }));

const storeIn = (currency: string | undefined) =>
  ({
    id: "store-1",
    name: "Corner Hardware",
    store_type: "retail",
    currency,
    storefront: {
      online_store_enabled: true,
      store_slug: "corner",
      pending_rebuild: false,
      dirty_since: null,
      theme: "emerald",
      available_themes: ["emerald"],
      delivery_available: true,
    },
  }) as unknown as AdminStoreDetail;

function renderTab(store: AdminStoreDetail) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false }, queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <StoreStorefrontTab store={store} />
    </QueryClientProvider>,
  );
}

const placeholderOf = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).placeholder;

describe("storefront settings examples follow the store's own country", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    request.mockReset();
    useAdminAuthStore.setState({ user: { id: "u1", email: "a@dumosrx.com", first_name: "A", last_name: "B", role: "super_admin" } });
  });

  it("shows a Nigerian number, transfer example and delivery note for a naira store", () => {
    renderTab(storeIn("NGN"));

    expect(placeholderOf("WhatsApp for orders")).toMatch(/^\+234 /);
    expect(placeholderOf("How to pay by transfer or mobile money")).not.toMatch(/MoMo|Orange|677/);
    expect(placeholderOf("Delivery note")).toMatch(/₦/);
    expect(placeholderOf("Delivery note")).not.toMatch(/Douala|FCFA/);
  });

  it("shows a Cameroonian number, mobile money example and FCFA delivery note for an XAF store", () => {
    renderTab(storeIn("XAF"));

    expect(placeholderOf("WhatsApp for orders")).toMatch(/^\+237 /);
    expect(placeholderOf("How to pay by transfer or mobile money")).toMatch(/MTN MoMo/);
    expect(placeholderOf("Delivery note")).toMatch(/FCFA/);
  });

  it("never names a real customer in the payment example, whatever the currency", () => {
    for (const currency of ["NGN", "XAF", "GHS", "EUR", undefined]) {
      const { unmount } = renderTab(storeIn(currency));
      expect(placeholderOf("How to pay by transfer or mobile money")).not.toMatch(/Divamax/i);
      unmount();
    }
  });

  it("falls back to a neutral country-code hint, not a Cameroon number, for a currency without an example", () => {
    renderTab(storeIn("EUR"));

    expect(placeholderOf("WhatsApp for orders")).not.toMatch(/\+237/);
    expect(placeholderOf("Delivery note")).not.toMatch(/Douala|FCFA/);
  });
});

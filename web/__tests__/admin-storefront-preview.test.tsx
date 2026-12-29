import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import StorefrontPreviewPage from "@/app/storefront-preview/page";
import { StorefrontPreviewFrame } from "@/components/admin/stores/details/storefront-preview-frame";
import { draftFrom } from "@/lib/admin/storefront-draft";
import { previewProfile, type StorefrontPreviewMessage } from "@/lib/admin/storefront-preview";
import type { AdminStoreDetail, AdminStorefrontEntitlements } from "@/lib/types/admin-store-detail";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/storefront-preview",
}));

const STARTER: AdminStorefrontEntitlements = {
  allowed_presets: ["clinic"],
  custom_accent_colour: false,
  checkout_whatsapp: false,
  checkout_transfer_mobile_money: false,
  services_on_storefront: false,
  visitor_language_switch: false,
  owner_self_edit_look: false,
  max_online_products: 50,
};

const storeWith = (storefront: Partial<AdminStoreDetail["storefront"]> = {}) =>
  ({
    id: "store-1",
    name: "Zobia Pharmacy",
    store_type: "pharmacy",
    currency: "NGN",
    location: "Owerri",
    phone: null,
    timezone: "Africa/Lagos",
    storefront: { online_store_enabled: false, store_slug: "zobia", pending_rebuild: false, dirty_since: null, theme: "clinic", ...storefront },
  }) as unknown as AdminStoreDetail;

const full = {
  theme: "studio",
  accent: "#0F6B58",
  whatsapp: "+2348000000000",
  allowSwitch: true,
  showServices: true,
  tagline: "Open late",
};

describe("previewProfile", () => {
  it("drops what the store's plan would drop, and falls back from a style outside the plan", () => {
    const store = storeWith({ entitlements: STARTER });
    const profile = previewProfile({ ...draftFrom(store.storefront), ...full }, store);

    expect(profile).toMatchObject({ theme: "clinic", accent: null, whatsapp: null, show_services: false, enabled_locales: ["en"], tagline: "Open late" });
  });

  it("keeps a classic colour on any plan", () => {
    const store = storeWith({ entitlements: STARTER });

    expect(previewProfile({ ...draftFrom(store.storefront), theme: "navy" }, store).theme).toBe("navy");
  });

  it("keeps everything against an older server that sends no plan", () => {
    const store = storeWith();
    const profile = previewProfile({ ...draftFrom(store.storefront), ...full }, store);

    expect(profile).toMatchObject({ theme: "studio", accent: "#0F6B58", whatsapp: "+2348000000000", show_services: true, enabled_locales: ["en", "fr"] });
  });
});

const message = (tagline: string): StorefrontPreviewMessage => ({
  type: "storefront-preview",
  slug: "zobia",
  store: { id: "store-1", name: "Zobia Pharmacy", store_type: "pharmacy", currency: "NGN" },
  storefront: { id: "store-1", slug: "zobia", name: "Zobia Pharmacy", theme: "clinic", tagline },
  products: [{ id: "p1", name: "Vitamin C", selling_price: "2500", quantity: 5 } as never],
  sample: true,
});

const post = (data: unknown, origin = window.location.origin) =>
  act(() => {
    window.dispatchEvent(new MessageEvent("message", { data, origin, source: window }));
  });

describe("the storefront preview page", () => {
  beforeEach(() => localStorage.clear());

  it("ignores a message from another origin", () => {
    render(<StorefrontPreviewPage />);

    post(message("Hijacked"), "https://evil.example");

    expect(screen.queryByText("Hijacked")).toBeNull();
  });

  it("renders the store from the admin page's message without writing to the visitor's storage", () => {
    render(<StorefrontPreviewPage />);

    post(message("Open late"));

    expect(screen.getByText("Open late")).toBeInTheDocument();
    expect(screen.getByText("Vitamin C")).toBeInTheDocument();
    expect(screen.getByText("Sample products")).toBeInTheDocument();
    expect(localStorage.length).toBe(0);
  });
});

describe("the admin preview frame", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("sends the unsaved draft to the frame once it is ready, and again 300ms after the draft changes", () => {
    const store = storeWith();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const ui = (tagline: string) => (
      <QueryClientProvider client={client}>
        <StorefrontPreviewFrame store={store} draft={{ ...draftFrom(store.storefront), tagline }} />
      </QueryClientProvider>
    );
    const view = render(ui("First"));
    const frame = screen.getByTitle("Storefront preview") as HTMLIFrameElement;
    const sent = vi.spyOn(frame.contentWindow as Window, "postMessage");
    const taglines = () => sent.mock.calls.map(([data]) => (data as StorefrontPreviewMessage).storefront.tagline);

    act(() => {
      window.dispatchEvent(new MessageEvent("message", { data: { type: "storefront-preview-ready" }, origin: window.location.origin, source: frame.contentWindow }));
    });
    expect(taglines()).toEqual(["First"]);
    expect(frame).toHaveAttribute("inert");

    view.rerender(ui("Second"));
    act(() => {
      vi.advanceTimersByTime(299);
    });
    expect(taglines()).toEqual(["First"]);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(taglines()).toEqual(["First", "Second"]);
    expect((sent.mock.calls[1][0] as StorefrontPreviewMessage).sample).toBe(true);
  });
});

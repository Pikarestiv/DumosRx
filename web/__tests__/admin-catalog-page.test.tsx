import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import CatalogPage from "@/app/admin/products/page";
import { ProvenanceChip } from "@/app/admin/products/provenance-chip";
import { webApiClient } from "@/lib/api/client";
import { useAdminAuthStore } from "@/lib/store/use-admin-auth-store";
import { SERVER_FAULT_MESSAGE } from "@/lib/api/base-client";
import type { CatalogFamilyRow } from "@/lib/types/admin-catalog";

const nav = vi.hoisted(() => ({
  url: "",
  listeners: new Set<() => void>(),
  replace(next: string) {
    nav.url = next.includes("?") ? next.slice(next.indexOf("?") + 1) : "";
    nav.listeners.forEach((l) => l());
  },
}));

vi.mock("next/navigation", async () => {
  const React = await import("react");
  return {
    useSearchParams: () => {
      const s = React.useSyncExternalStore(
        (cb) => {
          nav.listeners.add(cb);
          return () => nav.listeners.delete(cb);
        },
        () => nav.url,
        () => nav.url,
      );
      return new URLSearchParams(s);
    },
    useRouter: () => ({ replace: nav.replace, push: nav.replace }),
    usePathname: () => "/admin/products",
  };
});

const row = (i: number, over: Partial<CatalogFamilyRow> = {}): CatalogFamilyRow => ({
  id: `fam-${i}`,
  brand: `Brand ${i}`,
  generic_name: "Paracetamol",
  strength: "500mg",
  dosage_form: "Tablet",
  manufacturer: "Acme Labs",
  category: "Analgesics",
  variant_count: 3,
  store_count: 7,
  status: "active",
  provenance: { brand: "NAFDAC", generic_name: null, strength: "You", dosage_form: null, manufacturer: null, category: "Store" },
  needs_review: false,
  ...over,
});

const page = (rows: CatalogFamilyRow[], current = 1, last = 1, total = rows.length) => ({
  data: rows,
  current_page: current,
  last_page: last,
  total,
});

const counts = { category: 11, barcode: 22, nafdac: 33, details: 44 };

const request = vi.spyOn(webApiClient, "request");
const respond = (list: unknown) =>
  request.mockImplementation((url: string) => {
    return Promise.resolve((url.includes("missing-counts") ? counts : list) as never);
  });
const listCalls = () => request.mock.calls.map((c) => c[0] as string).filter((u) => !u.includes("missing-counts"));

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <CatalogPage />
    </QueryClientProvider>,
  );
}

const asRole = (role: string) =>
  useAdminAuthStore.setState({ user: { id: "u1", email: "a@b.c", first_name: "A", last_name: "B", role } });

describe("admin catalog page", () => {
  beforeEach(() => {
    request.mockReset();
    nav.url = "";
    asRole("super_admin");
  });

  it("renders nothing and calls no API for a non super_admin", () => {
    asRole("agent");
    const { container } = renderPage();
    expect(container).toBeEmptyDOMElement();
    expect(request).not.toHaveBeenCalled();
  });

  it("renders a 50-row page with family details, counts and pagination", async () => {
    respond(page(Array.from({ length: 50 }, (_, i) => row(i)), 1, 3, 120));
    renderPage();
    expect(await screen.findAllByText("Brand 0")).not.toHaveLength(0);
    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("row")).toHaveLength(51);
    expect(within(table).getAllByText(/Paracetamol/)).toHaveLength(50);
    expect(screen.getByText(/Page 1 of 3/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /previous/i })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /next/i }));
    expect(nav.url).toContain("page=2");
    await waitFor(() => expect(listCalls().some((u) => u.includes("page=2"))).toBe(true));
  });

  it("shows missing counts and uses the cards as URL filters", async () => {
    respond(page([row(1)]));
    renderPage();
    const card = await screen.findByRole("button", { name: /barcode.*22/i });
    expect(screen.getByRole("button", { name: /category.*11/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /nafdac number.*33/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /details.*44/i })).toBeInTheDocument();
    fireEvent.click(card);
    expect(nav.url).toContain("missing=barcode");
    await waitFor(() => expect(listCalls().some((u) => u.includes("missing=barcode"))).toBe(true));
    fireEvent.click(screen.getByRole("button", { name: /barcode.*22/i }));
    expect(nav.url).not.toContain("missing=");
  });

  it("restores filters from the URL and ignores unknown values", async () => {
    nav.url = "search=panadol&missing=nafdac&status=archived&source=You&page=4&family=fam-9";
    respond(page([row(1)], 4, 5, 200));
    renderPage();
    expect(await screen.findByDisplayValue("panadol")).toBeInTheDocument();
    const url = listCalls()[0];
    for (const part of ["search=panadol", "missing=nafdac", "status=archived", "source=You", "page=4"]) {
      expect(url).toContain(part);
    }
    expect(url).not.toContain("family");
  });

  it("drops invalid URL filter values", async () => {
    nav.url = "missing=__proto__&status=bogus&page=-3";
    respond(page([row(1)]));
    renderPage();
    await screen.findAllByText("Brand 1");
    const url = listCalls()[0];
    expect(url).not.toContain("missing=");
    expect(url).not.toContain("status=bogus");
    expect(url).not.toContain("page=-3");
  });

  it("debounces search into the URL and resets the page", async () => {
    nav.url = "page=3";
    respond(page([row(1)], 3, 5, 200));
    renderPage();
    const input = await screen.findByPlaceholderText(/search/i);
    fireEvent.change(input, { target: { value: "amox" } });
    await waitFor(() => expect(nav.url).toContain("search=amox"));
    expect(nav.url).not.toContain("page=");
  });

  it("opens a family through the family URL param", async () => {
    respond(page([row(1)]));
    renderPage();
    const table = await screen.findByRole("table");
    fireEvent.click(within(table).getByText("Brand 1"));
    expect(nav.url).toContain("family=fam-1");
  });

  it("renders provenance chips and the needs review flag", async () => {
    respond(page([row(1, { needs_review: true })]));
    renderPage();
    const table = await screen.findByRole("table");
    expect(within(table).getAllByText("NAFDAC").length).toBeGreaterThan(0);
    expect(within(table).getAllByText("You").length).toBeGreaterThan(0);
    expect(within(table).getAllByText("Store scan").length).toBeGreaterThan(0);
    expect(within(table).getByText("Needs review")).toBeInTheDocument();
  });

  it("shows the empty state for no results", async () => {
    respond(page([]));
    renderPage();
    expect(await screen.findByText(/no products match/i)).toBeInTheDocument();
  });

  it("shows a fixed error message, never the raw error text", async () => {
    request.mockRejectedValue(new Error("SQLSTATE[HY000] secret host db1"));
    renderPage();
    expect(await screen.findByText(SERVER_FAULT_MESSAGE)).toBeInTheDocument();
    expect(screen.queryByText(/SQLSTATE/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /retry/i })).toBeInTheDocument();
  });

  it("never renders a price, cost, stock figure or store name", async () => {
    respond(page([row(1)]));
    const { container } = renderPage();
    await screen.findByRole("table");
    expect(container.textContent).not.toMatch(/price|cost|₦|\$|stock level|store name/i);
  });
});

describe("ProvenanceChip", () => {
  it("labels each source", () => {
    render(
      <div>
        <ProvenanceChip source="Suggestions" />
        <ProvenanceChip source="You" />
      </div>,
    );
    expect(screen.getByText("Suggestions file")).toBeInTheDocument();
    expect(screen.getByText("You")).toBeInTheDocument();
  });

  it("renders the Conflicting marker for an unresolved field", () => {
    render(<ProvenanceChip source={null} conflicting />);
    expect(screen.getByText("Conflicting")).toBeInTheDocument();
  });
});

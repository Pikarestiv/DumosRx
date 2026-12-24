import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, fireEvent, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import CatalogPage from "@/app/admin/products/page";
import { ProvenanceChip } from "@/app/admin/products/provenance-chip";
import { webApiClient } from "@/lib/api/client";
import { useAdminAuthStore } from "@/lib/store/use-admin-auth-store";
import { catalogData } from "./helpers/admin-catalog";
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
    useRouter: () => ({ replace: (u: string) => nav.replace(u), push: (u: string) => nav.replace(u) }),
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

const noMatches = { matches: { data: [], current_page: 1, last_page: 1, total: 0 }, counts: { possible: 0, conflict: 0, unmatched: 0 } };

const request = vi.spyOn(webApiClient, "request");
const respond = (list: unknown) =>
  request.mockImplementation((url: string) => {
    if (url.includes("possible-matches")) return Promise.resolve(noMatches as never);
    if (url.endsWith("catalog/data")) return Promise.resolve(catalogData() as never);
    return Promise.resolve((url.includes("missing-counts") ? counts : list) as never);
  });
const listCalls = () => request.mock.calls.map((c) => c[0] as string).filter((u) => !u.includes("missing-counts") && !u.includes("possible-matches") && !u.endsWith("catalog/data"));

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

  it("debounces search: one URL update and one list request after typing stops", async () => {
    respond(page([row(1)]));
    renderPage();
    const input = await screen.findByPlaceholderText(/search/i);
    await screen.findAllByText("Brand 1");
    vi.useFakeTimers();
    try {
      const replaceSpy = vi.spyOn(nav, "replace");
      const before = listCalls().length;
      for (const value of ["a", "am", "amo"]) {
        fireEvent.change(input, { target: { value } });
        await act(() => vi.advanceTimersByTimeAsync(100));
      }
      expect(replaceSpy).not.toHaveBeenCalled();
      expect(listCalls()).toHaveLength(before);
      await act(() => vi.advanceTimersByTimeAsync(400));
      expect(replaceSpy).toHaveBeenCalledTimes(1);
      expect(nav.url).toBe("search=amo");
      expect(listCalls()).toHaveLength(before + 1);
      expect(listCalls().at(-1)).toContain("search=amo");
    } finally {
      vi.useRealTimers();
    }
  });

  it("limits the search input to the server maximum of 100 characters", async () => {
    respond(page([row(1)]));
    renderPage();
    expect(await screen.findByPlaceholderText(/search/i)).toHaveAttribute("maxlength", "100");
  });

  it("opens a family from the keyboard on the desktop table", async () => {
    respond(page([row(1)]));
    renderPage();
    const table = await screen.findByRole("table");
    const cells = within(table).getAllByRole("row")[1];
    expect(cells).toHaveAttribute("tabindex", "0");
    fireEvent.keyDown(cells, { key: "Enter" });
    expect(nav.url).toContain("family=fam-1");
    nav.url = "";
    fireEvent.keyDown(cells, { key: " " });
    expect(nav.url).toContain("family=fam-1");
  });

  it("marks the list busy while a new page loads and does not present stale paging as current", async () => {
    const lists: Array<(v: unknown) => void> = [];
    request.mockImplementation((url: string) =>
      url.includes("possible-matches")
        ? Promise.resolve(noMatches as never)
        : url.endsWith("catalog/data")
        ? Promise.resolve(catalogData() as never)
        : url.includes("missing-counts")
        ? Promise.resolve(counts as never)
        : new Promise((resolve) => lists.push(resolve as (v: unknown) => void)),
    );
    renderPage();
    await waitFor(() => expect(lists).toHaveLength(1));
    lists[0](page(Array.from({ length: 2 }, (_, i) => row(i)), 1, 3, 120));
    await screen.findByText(/Page 1 of 3/);
    fireEvent.click(screen.getByRole("button", { name: /next/i }));
    await waitFor(() => expect(lists).toHaveLength(2));
    expect(screen.getByTestId("catalog-results")).toHaveAttribute("aria-busy", "true");
    lists[1](page([row(9)], 2, 3, 120));
    await screen.findByText(/Page 2 of 3/);
    expect(screen.getByTestId("catalog-results")).toHaveAttribute("aria-busy", "false");
  });

  it.each([
    [403, /do not have access/i],
    [422, /filter could not be applied/i],
    [500, new RegExp(SERVER_FAULT_MESSAGE.slice(0, 20))],
  ])("shows a fixed message for a %i without server text", async (status, expected) => {
    request.mockRejectedValue(Object.assign(new Error("RAW server words"), { response: { status, data: { message: "RAW server words" } } }));
    renderPage();
    expect(await screen.findByText(expected)).toBeInTheDocument();
    expect(screen.queryByText(/RAW server words/)).not.toBeInTheDocument();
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

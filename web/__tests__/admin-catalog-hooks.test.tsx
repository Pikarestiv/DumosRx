import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { webApiClient } from "@/lib/api/client";
import { useAdminCatalogList, useCatalogMerge, useCatalogRevert } from "@/lib/hooks/use-admin-catalog";
import { catalogFiltersToParams, parseCatalogFilters } from "@/lib/catalog-filters";

const request = vi.spyOn(webApiClient, "request");

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { wrapper };
}

describe("catalog filters URL round-trip", () => {
  it("serialises and parses back to the same filters", () => {
    const filters = { search: "para cetamol&x", missing: "barcode", status: "all", source: "NAFDAC", page: 3 } as const;
    expect(parseCatalogFilters(catalogFiltersToParams(filters))).toEqual(filters);
  });
});

describe("catalog hooks", () => {
  beforeEach(() => request.mockReset());

  it("refetches the list after a merge succeeds", async () => {
    request.mockImplementation((url: string) => Promise.resolve(String(url).includes("merge") ? ({ id: "d1" } as never) : ({ data: [], current_page: 1, last_page: 1, total: 0 } as never)));
    const { wrapper } = setup();
    const { result } = renderHook(() => ({ list: useAdminCatalogList(parseCatalogFilters(new URLSearchParams())), merge: useCatalogMerge() }), { wrapper });
    await waitFor(() => expect(result.current.list.isSuccess).toBe(true));
    const before = request.mock.calls.filter((c) => !(c[0] as string).includes("merge")).length;
    await act(() => result.current.merge.mutateAsync({ target: "families", absorbedId: "a", survivorId: "b" }));
    expect(request).toHaveBeenCalledWith("admin/catalog/families/merge", { method: "POST", body: { absorbed_id: "a", survivor_id: "b" } });
    await waitFor(() => expect(request.mock.calls.filter((c) => !(c[0] as string).includes("merge")).length).toBeGreaterThan(before));
  });

  it("reverts a decision with DELETE", async () => {
    request.mockResolvedValue({ id: "d1" } as never);
    const { wrapper } = setup();
    const { result } = renderHook(() => useCatalogRevert(), { wrapper });
    await act(() => result.current.mutateAsync("d1"));
    expect(request).toHaveBeenCalledWith("admin/catalog/decisions/d1", { method: "DELETE" });
  });
});

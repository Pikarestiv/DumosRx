import { describe, it, expect, vi } from "vitest";
import React from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams("tab=daily_close&view=days"),
}));
vi.mock("@/lib/db/queries/day-close-summaries", () => ({
  getDayCloseSummaries: vi.fn(() => Promise.resolve([])),
}));

import { useDayCloses } from "@/lib/hooks/use-day-closes";

describe("useDayCloses with no end date", () => {
  it("keeps one stable query instead of refetching on every render", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client: queryClient }, children);
    const { result, rerender } = renderHook(() => useDayCloses(), { wrapper });

    act(() => result.current.setRange({ from: "2026-12-01" }));
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    rerender();
    rerender();
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));

    const openRange = queryClient
      .getQueryCache()
      .findAll({ queryKey: ["dailyCloseSummaries"] })
      .filter((q) => q.queryKey[1] === new Date(2026, 11, 1).toISOString());
    expect(openRange).toHaveLength(1);
  });
});

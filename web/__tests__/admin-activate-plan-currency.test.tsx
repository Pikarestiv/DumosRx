import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { SharedActivatePlanDialog } from "@/components/admin/shared-activate-plan-dialog";

vi.mock("@/lib/api/client", () => ({ webApiClient: { request: vi.fn() } }));

function renderDialog(currency?: string | null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <SharedActivatePlanDialog open onOpenChange={() => {}} targetName="Douala Hardware" currency={currency} onConfirm={() => {}} isPending={false} />
    </QueryClientProvider>,
  );
}

describe("activate paid plan dialog names the currency the payment is recorded in", () => {
  it("asks for the amount in FCFA for a Central African CFA store", () => {
    renderDialog("XAF");

    expect(screen.getByText("Amount Paid (FCFA)")).toBeTruthy();
    expect(screen.queryByText("Amount Paid (₦)")).toBeNull();
  });

  it("asks for naira for a naira store and when the currency is unknown", () => {
    const { unmount } = renderDialog("NGN");
    expect(screen.getByText("Amount Paid (₦)")).toBeTruthy();
    unmount();

    renderDialog(null);
    expect(screen.getByText("Amount Paid (₦)")).toBeTruthy();
  });
});

import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import type { ReactNode } from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ReferralsManager } from "@/components/admin/marketing/referrals-manager";

const { mockRequest } = vi.hoisted(() => ({ mockRequest: vi.fn() }));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/api/client", () => ({ webApiClient: { request: mockRequest } }));

beforeAll(() => {
  Element.prototype.hasPointerCapture = Element.prototype.hasPointerCapture || (() => false);
  Element.prototype.setPointerCapture = Element.prototype.setPointerCapture || (() => {});
  Element.prototype.releasePointerCapture = Element.prototype.releasePointerCapture || (() => {});
  Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || (() => {});
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});

const emptyPage = { data: [], meta: { current_page: 1, last_page: 1, total: 0, per_page: 20 } };
const ada = { id: "ada", name: "Ada Obi", first_name: "Ada", last_name: "Obi", email: "ada@x.com" };
const bola = {
  id: "bola", first_name: "Bola", last_name: "Ade", email: "bola@x.com",
  created_at: "2026-11-01T10:00:00Z", referred_by: null, store: { name: "Bola Pharmacy" },
};

function routeRequests(url: string) {
  if (url === "admin/referrals/summary") return Promise.resolve({ total_referrals: 1, total_credits_earned: 0, total_credits_spent: 0, active_referrers: 1 });
  if (url === "admin/referrals/settings") return Promise.resolve({ enabled: true, reward_percentage: 10, reward_trigger: "recurring", allow_full_credit_payment: true });
  if (url.startsWith("admin/referrals?referrer_id=ada")) return Promise.resolve({ ...emptyPage, data: [bola] });
  if (url.startsWith("admin/referrals") ) return Promise.resolve(emptyPage);
  if (url.startsWith("admin/users")) return Promise.resolve({ ...emptyPage, data: [ada] });
  if (url === "admin/referrals/adjust-credits") return Promise.resolve({ message: "ok", referral_credits: 800 });
  return Promise.reject(new Error(`unexpected ${url}`));
}

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

async function openDialogAndPickAda(user: ReturnType<typeof userEvent.setup>) {
  render(<ReferralsManager />, { wrapper });
  await user.click(await screen.findByRole("button", { name: /adjust user balance/i }));
  const dialog = await screen.findByRole("dialog");
  await user.click(within(dialog).getByRole("combobox", { name: "" }));
  await user.click(await screen.findByText("ada@x.com"));
  return dialog;
}

describe("referral credit adjustment linked to a referral", () => {
  beforeEach(() => {
    mockRequest.mockReset();
    mockRequest.mockImplementation(routeRequests);
  });

  it("links the credit to a chosen referral and payment reference, and previews the ledger entry", async () => {
    const user = userEvent.setup();
    const dialog = await openDialogAndPickAda(user);

    await user.click(within(dialog).getByRole("combobox", { name: "Referred user" }));
    await user.click(await screen.findByRole("option", { name: "Bola Ade (Bola Pharmacy)" }));
    await user.type(within(dialog).getByLabelText("Amount (₦)"), "800");
    await user.type(within(dialog).getByLabelText("Reason / Description"), "Bank transfer reward");
    await user.type(within(dialog).getByLabelText("Payment reference (optional)"), "GTB-1");
    await user.click(within(dialog).getByRole("button", { name: "Review Adjustment" }));

    expect(within(dialog).getByText("[Admin Adjustment] Bank transfer reward (ref: GTB-1)")).toBeInTheDocument();
    expect(within(dialog).getByText("Bola Ade (Bola Pharmacy)")).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Apply Adjustment" }));

    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith("admin/referrals/adjust-credits", {
        method: "POST",
        body: {
          user_id: "ada",
          amount: 800,
          type: "admin_adjustment",
          description: "Bank transfer reward",
          referred_user_id: "bola",
          reference: "GTB-1",
        },
      }),
    );
  });

  it("hides the referral picker for a deduction and sends no link", async () => {
    const user = userEvent.setup();
    const dialog = await openDialogAndPickAda(user);

    await user.click(within(dialog).getByRole("combobox", { name: "Referred user" }));
    await user.click(await screen.findByRole("option", { name: "Bola Ade (Bola Pharmacy)" }));
    await user.click(within(dialog).getByLabelText("Adjustment Type"));
    await user.click(await screen.findByRole("option", { name: /deduct/i }));

    expect(within(dialog).queryByRole("combobox", { name: "Referred user" })).not.toBeInTheDocument();

    await user.type(within(dialog).getByLabelText("Amount (₦)"), "100");
    await user.type(within(dialog).getByLabelText("Reason / Description"), "Clawback");
    await user.click(within(dialog).getByRole("button", { name: "Review Adjustment" }));
    expect(within(dialog).getByText("[Admin Adjustment] Clawback")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Apply Adjustment" }));

    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith("admin/referrals/adjust-credits", {
        method: "POST",
        body: { user_id: "ada", amount: 100, type: "spent", description: "Clawback", referred_user_id: undefined, reference: undefined },
      }),
    );
  });
});

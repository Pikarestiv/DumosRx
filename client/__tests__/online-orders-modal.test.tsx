import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const { getOrders, markReady, toastSuccess, toastError, store, permissions } = vi.hoisted(() => ({
  getOrders: vi.fn(),
  markReady: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  store: { current: { id: "store1", currency: "XAF", online_store_enabled: 1 } as Record<string, unknown> },
  permissions: { current: new Set(["process_sales"]) },
}));

vi.mock("@/lib/api/client", () => ({ apiClient: { getOnlineOrders: getOrders, markOnlineOrderReady: markReady } }));
vi.mock("sonner", () => ({ toast: { success: toastSuccess, error: toastError } }));
vi.mock("@/lib/context/auth-context", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("@/lib/context/store-context", () => ({ useStore: () => ({ storeProfile: store.current, storeType: "pharmacy" }) }));
vi.mock("@/lib/hooks/use-permissions", () => ({ useHasPermission: (key: string) => permissions.current.has(key) }));
vi.mock("@/lib/hooks/use-uppercase-display", () => ({ useUppercaseDisplayClass: () => "" }));
vi.mock("@/lib/hooks/use-stock-visibility", () => ({ useStockVisibility: () => ({ canSeeQuantities: true }) }));
vi.mock("@/lib/hooks/use-feature-gate", () => ({ useFeatureGate: () => ({ canSellWithoutStock: false }) }));
vi.mock("@/components/ui/responsive-modal", () => ({
  ResponsiveModal: ({ open, children }: { open: boolean; children: React.ReactNode }) => (open ? <div>{children}</div> : null),
}));

import { OnlineOrdersModal } from "@/components/pos/online-orders-modal";
import { useOnlineOrdersModal } from "@/lib/store/use-online-orders-modal";

const order = (overrides: Record<string, unknown> = {}) => ({
  id: "o1",
  customer_name: "Marie Ngo",
  customer_phone: "677123456",
  customer_email: "marie@example.com",
  fulfilment_method: "pickup",
  total_amount: 3000,
  payment_method: "transfer",
  order_status: "pending",
  ready_at: null,
  created_at: "2026-11-15T10:00:00Z",
  items: [],
  ...overrides,
});

function renderModal() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <OnlineOrdersModal />
    </QueryClientProvider>,
  );
}

const setOnline = (online: boolean) => Object.defineProperty(navigator, "onLine", { configurable: true, get: () => online });

describe("online orders modal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem("auth_token", "t");
    store.current = { id: "store1", currency: "XAF", online_store_enabled: 1 };
    permissions.current = new Set(["process_sales"]);
    setOnline(true);
    useOnlineOrdersModal.getState().onOpen();
  });

  afterEach(() => {
    localStorage.clear();
    useOnlineOrdersModal.getState().onClose();
  });

  it("asks for the active store's orders and emails a customer who gave an address", async () => {
    getOrders.mockResolvedValueOnce({ orders: [order()] }).mockResolvedValue({ orders: [order({ ready_at: "2026-11-15T10:05:00Z" })] });
    markReady.mockResolvedValue({ order: order(), emailed: true });
    renderModal();

    fireEvent.click(await screen.findByRole("button", { name: "Email customer: ready" }));

    await waitFor(() => expect(markReady).toHaveBeenCalledWith("o1", "store1"));
    expect(getOrders).toHaveBeenCalledWith("store1");
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("Customer emailed that their order is ready"));
    expect(await screen.findByText("Ready")).toBeTruthy();
  });

  it("tells staff to phone a customer who left no email", async () => {
    getOrders.mockResolvedValue({ orders: [order({ customer_email: null })] });
    markReady.mockResolvedValue({ order: order(), emailed: false });
    renderModal();

    fireEvent.click(await screen.findByRole("button", { name: "Mark ready" }));

    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith(expect.stringContaining("call 677123456")));
  });

  it("tells staff without the permission to ask a manager instead of showing the server's wording", async () => {
    getOrders.mockResolvedValue({ orders: [order({ customer_email: null })] });
    markReady.mockRejectedValue(Object.assign(new Error("You need the process_sales permission to do this."), { status: 403, code: "forbidden", details: { code: "forbidden", message: "You need the process_sales permission to do this." } }));
    renderModal();

    fireEvent.click(await screen.findByRole("button", { name: "Mark ready" }));

    await waitFor(() => expect(toastError).toHaveBeenCalledWith("You don't have permission to do this. Ask a manager."));
  });

  it("shows an error, never 'No online orders found', when the request fails", async () => {
    getOrders.mockRejectedValue(Object.assign(new Error("Network Error"), { status: undefined }));
    renderModal();

    expect(await screen.findByText(/Couldn't load online orders/)).toBeTruthy();
    expect(screen.queryByText("No online orders found")).toBeNull();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("says the till is offline and makes no request", async () => {
    setOnline(false);
    renderModal();

    expect(await screen.findByText("You're offline")).toBeTruthy();
    expect(screen.queryByText("No online orders found")).toBeNull();
    expect(getOrders).not.toHaveBeenCalled();
  });

  it("shows the empty state only for a successful empty answer", async () => {
    getOrders.mockResolvedValue({ orders: [] });
    renderModal();

    expect(await screen.findByText("No online orders found")).toBeTruthy();
  });

  it("names who holds a claimed order and offers takeover only to a manager", async () => {
    getOrders.mockResolvedValue({ orders: [order({ claim_live: true, claimed_by_name: "Ada", claimed_device_label: "Front till" })] });
    const { unmount } = renderModal();

    expect(await screen.findByText("Ada is handling this on Front till.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Fulfil/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Take over" })).toBeNull();
    unmount();

    permissions.current = new Set(["process_sales", "manage_online_store"]);
    renderModal();
    expect(await screen.findByRole("button", { name: "Take over" })).toBeTruthy();
  });

  it("flags an orphaned sale, with Recover for managers and 'Ask a manager' for cashiers", async () => {
    const orphan = order({ id: "o9", order_status: "fulfilled", sale_state: "orphaned", has_snapshot: true, fulfilled_device_label: "Back till" });
    getOrders.mockResolvedValue({ orders: [], awaiting_sale: [orphan] });
    const { unmount } = renderModal();

    expect(await screen.findByText(/Sale not recorded: fulfilled on Back till/)).toBeTruthy();
    expect(screen.getByText("Ask a manager")).toBeTruthy();
    unmount();

    permissions.current = new Set(["process_sales", "manage_online_store"]);
    renderModal();
    expect(await screen.findByRole("button", { name: "Recover" })).toBeTruthy();
  });

  it("refetches per store, so another branch's orders never show", async () => {
    getOrders.mockImplementation((storeId: string) => Promise.resolve({ orders: [order({ id: storeId, customer_name: `Customer of ${storeId}` })] }));
    const { unmount } = renderModal();
    expect(await screen.findByText("Customer of store1")).toBeTruthy();
    unmount();

    store.current = { ...store.current, id: "store2" };
    renderModal();
    expect(await screen.findByText("Customer of store2")).toBeTruthy();
    expect(screen.queryByText("Customer of store1")).toBeNull();
  });
});

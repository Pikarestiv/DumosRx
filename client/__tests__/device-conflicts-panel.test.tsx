import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const { api, auth, perms } = vi.hoisted(() => ({
  api: { getUnitConflicts: vi.fn(), resolveUnitConflictAsDistinct: vi.fn(() => Promise.resolve({})), recordImeiException: vi.fn() },
  auth: { current: { user: { id: "u1", role: "manager" }, verifyPin: vi.fn(() => Promise.resolve(true)) } },
  perms: { current: new Set<string>(["adjust_stock_counts"]) },
}));
vi.mock("@/lib/api/client", () => ({ apiClient: api }));
vi.mock("@/lib/context/auth-context", () => ({ useAuth: () => auth.current }));
vi.mock("@/lib/hooks/use-permissions", () => ({ useHasPermission: (k: string) => perms.current.has(k) }));
vi.mock("@/lib/db/sync-engine", () => ({ sync: vi.fn(() => Promise.resolve({ success: true })) }));
vi.mock("@/lib/db/core", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/db/core")>()), getActiveStoreId: () => "s1" }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { DeviceConflictsPanel } from "@/components/devices/device-conflicts-panel";
import { ReturnDeviceTicksRow } from "@/components/pos/return-device-ticks";

const unit = (id: string, store: string) => ({ id, store_id: store, store_name: store === "s1" ? "Front" : "Back", product_id: "p", product_name: "Phone X", imei_1: null, imei_2: null, serial_number: "AB123", registered_at: "2026-12-20T10:00:00Z", live: true });
const conflict = (kind: "imei" | "serial") => ({ id: "c1", type: "identity", kind, value: kind === "imei" ? "490154203237518" : "AB123", detected_at: "2026-12-21T10:00:00Z", sale_ids: [], holder: unit("h", "s2"), conflicting: unit("x", "s1") });

const renderPanel = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}><DeviceConflictsPanel /></QueryClientProvider>);

describe("device conflicts and return ticks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true });
    auth.current.user = { id: "u1", role: "manager" };
    perms.current = new Set(["adjust_stock_counts"]);
  });

  it("says the business-wide list needs a connection when offline", () => {
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
    renderPanel();
    expect(screen.getByText(/needs an internet connection/)).toBeTruthy();
    expect(api.getUnitConflicts).not.toHaveBeenCalled();
  });

  it("records a serial conflict as different devices with the reason given", async () => {
    api.getUnitConflicts.mockResolvedValue({ conflicts: [conflict("serial")] });
    renderPanel();

    fireEvent.change(await screen.findByLabelText("Reason they are different devices"), { target: { value: "two brands share it" } });
    fireEvent.click(screen.getByRole("button", { name: "Different devices" }));

    await waitFor(() => expect(api.resolveUnitConflictAsDistinct).toHaveBeenCalledWith("c1", "two brands share it"));
  });

  it("offers the IMEI exception to the owner only, never to a manager", async () => {
    api.getUnitConflicts.mockResolvedValue({ conflicts: [conflict("imei")] });
    const { unmount } = renderPanel();
    await screen.findByText(/is recorded twice/);
    expect(screen.queryByRole("button", { name: /IMEI exception/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Different devices" })).toBeNull();
    unmount();

    auth.current.user = { id: "o1", role: "store_owner" };
    renderPanel();
    expect(await screen.findByRole("button", { name: /record an IMEI exception/ })).toBeTruthy();
  });

  it("ticks devices back and marks faulty ones, and can't tick a device already returned", () => {
    const onChange = vi.fn();
    render(<table><tbody><ReturnDeviceTicksRow devices={[{ id: "a", label: "IMEI 1", out: true }, { id: "b", label: "IMEI 2", out: false }]} unitIds={["a"]} faultyUnitIds={[]} onChange={onChange} /></tbody></table>);

    fireEvent.click(screen.getByLabelText("IMEI 1 is faulty"));
    expect(onChange).toHaveBeenLastCalledWith([], ["a"]);
    expect((screen.getByLabelText("Return IMEI 2") as HTMLButtonElement).disabled).toBe(true);
  });
});

import { describe, it, expect, vi, beforeEach } from "vitest";
import { useTimeFormatPreference } from "@/lib/store/use-time-format-preference";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import React from "react";
import { SessionsList } from "@/components/settings/account/sessions-list";
import type { Session } from "@/lib/types/user";

vi.mock("@/lib/utils/device-id", () => ({ getDeviceId: () => "DRX-LOCAL-TILL-1" }));
vi.mock("@/components/settings/account/relink-code-dialog", () => ({
  RelinkCodeDialog: () => <button type="button">Link a new device</button>,
}));
vi.mock("@/components/settings/shared/row-actions", () => ({
  RowActions: ({ name, menu }: { name: string; menu: { label: string; onSelect: () => void }[] }) => (
    <div aria-label={`Actions for ${name}`}>
      {menu.map((item) => (
        <button key={item.label} type="button" onClick={item.onSelect}>{`${item.label} ${name}`}</button>
      ))}
    </div>
  ),
}));

const auth = vi.hoisted(() => ({ user: { role: "store_owner" } }));
vi.mock("@/lib/context/auth-context", () => ({ useAuth: () => auth }));
vi.mock("@/lib/context/store-context", () => ({ useStore: () => ({ storeProfile: { name: "Pikalocal Store" } }) }));

const revokeAll = vi.hoisted(() => vi.fn());
const revokeOne = vi.hoisted(() => vi.fn());
const sessions: Session[] = [
  {
    id: "token-1", name: "Client App", device_id: "DRX-LOCAL-TILL-1", ip_address: "192.168.1.50",
    user_agent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/120.0.0.0 Safari/537.36",
    last_used_at: "2026-11-03T22:50:00Z", created_at: "2026-11-01T10:00:00Z", is_current: true,
  },
  {
    id: "token-2", name: "web", device_id: "DRX-WEB-REMOTE-9", ip_address: null, store_id: "store-2",
    store_name: "Pikalocal 2", device_label: "Back counter",
    user_agent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/122.0.0.0 Safari/537.36",
    last_used_at: "2026-11-03T21:15:00", created_at: "2026-11-02T12:00:00Z", is_current: false,
  },
  {
    id: "token-3", name: "web", device_id: null, ip_address: null, user_agent: null,
    last_used_at: "2026-11-03T20:00:00Z", created_at: "2026-11-02T12:00:00Z", is_current: false,
  },
];

vi.mock("@/lib/hooks/use-sessions", () => ({
  useSessions: () => ({ data: sessions, isLoading: false, isError: false }),
  useRevokeSessionMutation: () => ({ mutateAsync: revokeOne, isPending: false }),
  useRevokeAllSessionsMutation: () => ({ mutateAsync: revokeAll, isPending: false }),
  useRenameSessionMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

describe("SessionsList (Devices card)", () => {
  beforeEach(() => {
    useTimeFormatPreference.getState().setTimeFormat("24h");
    revokeAll.mockReset().mockResolvedValue({});
    revokeOne.mockReset().mockResolvedValue({});
    auth.user = { role: "store_owner" };
  });

  it("marks this device, names the branch each device works as, and pairs every ID with a name", () => {
    render(<SessionsList />);

    expect(screen.getByText("This device")).toBeTruthy();
    expect(screen.getByText("Client App")).toBeTruthy();
    expect(screen.getByText("Pikalocal Store")).toBeTruthy();
    expect(screen.getByText("DRX-LOCAL-TILL-1 · 192.168.1.50")).toBeTruthy();
    expect(screen.getByText("Back counter")).toBeTruthy();
    expect(screen.getByText("Pikalocal 2")).toBeTruthy();
    expect(screen.getByText(/Last active 03\/11\/2026 21:15/)).toBeTruthy();
    expect(screen.getByText("DRX-WEB-REMOTE-9 · Unknown IP")).toBeTruthy();
    expect(screen.getByText("Web Browser")).toBeTruthy();
  });

  it("gives the current device no menu, and offers Rename only on synced devices to the owner", () => {
    render(<SessionsList />);

    expect(screen.queryByLabelText("Actions for Client App")).toBeNull();
    expect(screen.getByRole("button", { name: "Rename Back counter" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Rename Web Browser" })).toBeNull();
    expect(screen.getByRole("button", { name: "Sign out Web Browser" })).toBeTruthy();
  });

  it("hides Rename from staff", () => {
    auth.user = { role: "manager" };
    render(<SessionsList />);

    expect(screen.queryByRole("button", { name: "Rename Back counter" })).toBeNull();
  });

  it("signs out all other devices only after confirming", async () => {
    render(<SessionsList />);

    fireEvent.click(screen.getByRole("button", { name: "Sign out all other devices" }));
    expect(revokeAll).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "Sign out others" }));

    await waitFor(() => expect(revokeAll).toHaveBeenCalledTimes(1));
  });

  it("signs out one device from its menu", async () => {
    render(<SessionsList />);

    fireEvent.click(screen.getByRole("button", { name: "Sign out Back counter" }));

    await waitFor(() => expect(revokeOne).toHaveBeenCalledWith("token-2"));
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { useTimeFormatPreference } from "@/lib/store/use-time-format-preference";
import { render, screen } from "@testing-library/react";
import { FleetList } from "@/components/settings/store/fleet-list";
import { branchSyncStatus } from "@/lib/branch-sync-status";
import type { FleetStore } from "@/lib/types/store";

vi.mock("@/lib/context/auth-context", () => ({ useAuth: () => ({ user: { role: "store_owner" } }) }));
vi.mock("@/components/settings/shared/row-actions", () => ({ RowActions: () => null }));

const now = new Date("2026-12-10T12:00:00Z");
const minutesAgo = (m: number) => new Date(now.getTime() - m * 60_000).toISOString();

describe("branchSyncStatus", () => {
  beforeEach(() => useTimeFormatPreference.getState().setTimeFormat("24h"));

  it("is online when the branch synced in the last 30 minutes, offline after", () => {
    expect(branchSyncStatus(minutesAgo(5), now)).toEqual({ online: true, synced: "synced 5 minutes ago" });
    expect(branchSyncStatus(minutesAgo(29), now).online).toBe(true);
    expect(branchSyncStatus(minutesAgo(30), now).online).toBe(false);
    expect(branchSyncStatus(minutesAgo(0.2), now).synced).toBe("synced just now");
  });

  it("reads the server's microsecond timestamps and falls back to a full date after a day", () => {
    expect(branchSyncStatus("2026-12-10T11:50:00.000000Z", now)).toEqual({ online: true, synced: "synced 10 minutes ago" });
    expect(branchSyncStatus(minutesAgo(60 * 48), now).synced).toMatch(/^last synced \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/);
  });

  it("says never synced for a missing or broken timestamp", () => {
    for (const value of [null, undefined, "", "not a date"]) {
      expect(branchSyncStatus(value, now)).toEqual({ online: false, synced: "never synced" });
    }
  });
});

describe("FleetList", () => {
  it("shows a recently synced branch as Online, under its name and details", () => {
    const store = {
      id: "s2", name: "Pikalocal 2", store_type: "general", address: "12 Allen Avenue",
      status: "Active", last_sync_at: new Date(Date.now() - 2 * 60_000).toISOString(),
    } as unknown as FleetStore;
    render(<FleetList stores={[store]} isLoading={false} activeStoreId="s1" onEdit={vi.fn()} onDelete={vi.fn()} />);

    const details = screen.getByText(/12 Allen Avenue/).parentElement;
    expect(details?.textContent).toContain("Pikalocal 2");
    expect(details?.textContent).toContain("Online· synced 2 minutes ago");
  });

  it("ignores the suspension status column that used to read as Offline", () => {
    const store = { id: "s3", name: "Old", store_type: "general", status: "Active", last_sync_at: null } as unknown as FleetStore;
    render(<FleetList stores={[store]} isLoading={false} activeStoreId="s1" onEdit={vi.fn()} onDelete={vi.fn()} />);

    expect(screen.getByText("Offline")).toBeTruthy();
    expect(screen.getByText("· never synced")).toBeTruthy();
  });
});

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StoreSyncTab } from "@/components/admin/stores/details/store-sync-tab";
import { webApiClient } from "@/lib/api/client";
import type { StoreSyncDevices } from "@/lib/types/admin-sync-devices";
import { asAdmin } from "./helpers/admin-stores";
import { detailStore } from "./helpers/admin-store-detail";
import { device, renderWithClient, stuckDevice, summary, syncDevices } from "./helpers/admin-sync-devices";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

const request = vi.spyOn(webApiClient, "request");
const server = { devices: syncDevices() as StoreSyncDevices | null, commands: [] as unknown[] };

const health = {
  store_name: "Zobia Pharmacy",
  last_sync_at: null,
  daily: [{ date: "2026-12-24", accepted: 188, refused: 47, conflicted: 0 }],
  reasons: [{ reason: "server_error", count: 47, tables: ["products"], last_at: "2026-12-24T09:12:00Z", device_id: null, device_label: null }],
  failures: { data: [], meta: { current_page: 1, last_page: 1, total: 0 } },
};

const renderTab = () => renderWithClient(<StoreSyncTab store={detailStore()} />);

describe("Store Sync tab", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-24T10:00:00Z"));
    server.devices = syncDevices();
    server.commands = [];
    request.mockReset();
    request.mockImplementation((url: string) => {
      if (url === "admin/stores/st-1/sync-devices") {
        return server.devices ? Promise.resolve(server.devices as never) : Promise.reject({ response: { status: 404 } });
      }
      if (url.startsWith("admin/sync/stores/st-1")) return Promise.resolve(health as never);
      if (url === "admin/stores/st-1/sync-commands") return Promise.resolve({ commands: server.commands } as never);
      if (url === "admin/client/version") return Promise.resolve({ build_sha: "abcdef12" } as never);
      return Promise.reject({ response: { status: 404 } });
    });
    asAdmin("super_admin");
  });

  afterEach(() => vi.useRealTimers());

  it("stacks Needs you, Devices with the stopped group inside, then the last 7 days and refusals", async () => {
    server.devices = syncDevices({
      summary: summary({ level: "stuck", counts: { stuck_changes: 120 } }),
      devices: [stuckDevice("DRX-SAMPLE01")],
      stopped: [device("DRX-OLD1", { device_label: "Front till (old)", last_report_at: "2026-12-04T09:00:00Z" })],
    });
    renderTab();

    await screen.findByRole("heading", { name: "Needs you" });
    const headings = screen.getAllByRole("heading", { level: 2 });
    expect(headings.map((heading) => heading.textContent)).toEqual(["Needs you", "Devices", "Last 7 days", "Why changes were refused"]);
    const devices = screen.getByRole("heading", { name: "Devices" }).closest("section") as HTMLElement;
    expect(within(devices).getByRole("button", { name: /1 device stopped reporting/ })).toHaveAttribute("aria-expanded", "false");
    expect(await screen.findByText("Server error while saving")).toBeInTheDocument();
    expect(screen.queryByText("Sync Settings")).not.toBeInTheDocument();
  });

  it("opens the stopped group when no device is live", async () => {
    server.devices = syncDevices({ devices: [], stopped: [device("DRX-OLD1", { last_report_at: "2026-12-04T09:00:00Z" })] });
    renderTab();

    expect(await screen.findByRole("button", { name: /1 device stopped reporting/ })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("No device has reported in the last 14 days.")).toBeInTheDocument();
  });

  it("offers retry for each stuck change inside the compare panel", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    server.devices = syncDevices({ devices: [stuckDevice("DRX-SAMPLE01")] });
    renderTab();

    await user.click(await screen.findByRole("button", { name: "Compare Main till with the cloud" }));
    const table = screen.getByRole("table", { name: "Devices" });
    await user.click(within(table).getByRole("button", { name: "Retry" }));

    expect(request).toHaveBeenCalledWith("admin/stores/st-1/sync-commands", {
      method: "POST",
      body: JSON.stringify({ device_id: "DRX-SAMPLE01", action: "retry", table_name: "products", record_id: "3f2a91c4" }),
    });
  });

  it("calls a report older than the comparison window an old report rather than a match", async () => {
    server.devices = syncDevices({
      devices: [device("DRX-1", { last_report_at: "2026-12-21T10:00:00Z", records: { verdict: "not_comparable", tables: [] }, stock: { verdict: "not_comparable" } })],
    });
    renderTab();

    const row = (await screen.findAllByText("Till -1"))[0].closest("tr") as HTMLElement;
    expect(within(row).getAllByText("Old report")).toHaveLength(2);
    expect(within(row).getByText("3 days ago")).toHaveAttribute("title", "21/12/2026 10:00");
  });

  it.each([
    [{ status: "applied", acted_at: "2026-12-24T09:40:00Z", result: null }, "Report received 24/12/2026 09:40"],
    [{ status: "refused", acted_at: "2026-12-24T09:40:00Z", result: "The till could not build the report" }, "The till could not build the report"],
    [{ status: "sent", acted_at: null, result: null }, "Building its report"],
  ])("shows a report request that is %o", async (command, text) => {
    server.commands = [{ id: "c1", device_id: "DRX-SAMPLE11", action: "send_device_report", table_name: null, record_id: null, issued_at: null, ...command }];
    renderTab();

    expect(await within(await screen.findByRole("table", { name: "Devices" })).findByText(text)).toBeInTheDocument();
  });

  it("keeps the tab working against an older server without the devices endpoint", async () => {
    server.devices = null;
    renderTab();

    expect(await screen.findByText("This server doesn't list devices yet. It needs the latest server update.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Last 7 days" })).toBeInTheDocument();
  });

  it("gives phone controls a 44px target", async () => {
    server.devices = syncDevices({ devices: [stuckDevice("DRX-SAMPLE01")] });
    renderTab();

    const cards = await screen.findByRole("list", { name: "Devices" });
    expect(within(cards).getByRole("button", { name: "Actions for Main till" })).toHaveClass("h-11", "w-11");
    expect(within(cards).getByRole("button", { name: "Compare with the cloud" })).toHaveClass("h-11");
    expect(screen.getByRole("button", { name: "Ask all to report" })).toHaveClass("h-11");
  });
});

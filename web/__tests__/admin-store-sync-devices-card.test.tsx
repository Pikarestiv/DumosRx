import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StoreSyncDevicesCard } from "@/components/admin/stores/details/store-sync-devices-card";
import { LatestBuildShaProvider } from "@/components/admin/stores/details/store-detail-primitives";
import { webApiClient } from "@/lib/api/client";
import type { StoreSyncDevices } from "@/lib/types/admin-sync-devices";
import { asAdmin } from "./helpers/admin-stores";
import { compared, device, renderWithClient, stuckDevice, syncDevices, withMoney } from "./helpers/admin-sync-devices";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

const request = vi.spyOn(webApiClient, "request");
const commands = { list: [] as unknown[] };

const laptop = withMoney(
  device("DRX-SAMPLE03", {
    device_label: "Back office laptop",
    user_name: "Blessing Okoro",
    build_sha: "oldbuild1",
    records: { verdict: "catching_up", reported_at: "2026-12-24T09:00:00Z", tables: compared([3097, 3098], "behind") },
    stock: { verdict: "amber", reported_at: "2026-12-24T09:00:00Z", device_quantity_sum: 12914, server_quantity_sum: 12911, quantity_delta: 3, device_batch_count: 1939, server_batch_count: 1939, batch_delta: 0 },
  }),
  9480000,
  9480000,
);

const fleet = (): StoreSyncDevices =>
  syncDevices({
    devices: [stuckDevice("DRX-SAMPLE01"), laptop],
    stopped: [device("DRX-OLD1", { device_label: "Front till (old)", last_report_at: "2026-12-04T09:00:00Z" })],
  });

const render = (data: StoreSyncDevices | undefined = fleet(), error: unknown = null) =>
  renderWithClient(
    <LatestBuildShaProvider value="abcdef12">
      <StoreSyncDevicesCard storeId="st-1" currency="NGN" data={data} isLoading={false} error={error} />
    </LatestBuildShaProvider>,
  );

const table = () => screen.getByRole("table", { name: "Devices" });
const row = (name: string) => within(table()).getByText(name).closest("tr") as HTMLElement;

describe("Devices card", () => {
  beforeEach(() => {
    request.mockReset();
    commands.list = [];
    request.mockImplementation((url: string, init?: { method?: string }) => {
      if (url === "admin/stores/st-1/sync-commands" && !init) return Promise.resolve({ commands: commands.list } as never);
      return Promise.resolve({ id: "cmd" } as never);
    });
    asAdmin("super_admin");
  });

  it("shows one row per live device with each column from the server's verdicts", () => {
    render();

    expect(within(table()).getAllByRole("row")).toHaveLength(3);
    expect(within(row("Main till")).getByText("120 stuck")).toHaveClass("text-rose-700");
    expect(within(row("Main till")).getAllByText("After it sends")).toHaveLength(2);
    expect(within(row("Back office laptop")).getByText("1 sale behind")).toBeInTheDocument();
    expect(within(row("Back office laptop")).getByText("3 units more")).toHaveClass("text-amber-700");
    expect(within(row("Back office laptop")).getByText("Older build")).toBeInTheDocument();
    expect(within(row("Back office laptop")).getByText("Nothing")).toBeInTheDocument();
    expect(within(table()).queryByText("Front till (old)")).not.toBeInTheDocument();
  });

  it("compares sale lines, units, batches and stock at cost for a super admin", async () => {
    const user = userEvent.setup();
    render();

    await user.click(within(table()).getByRole("button", { name: "Compare Back office laptop with the cloud" }));
    const compare = within(table()).getByRole("table", { name: "Back office laptop compared with the cloud" });
    const line = (label: string) => within(within(compare).getByRole("rowheader", { name: label }).closest("tr") as HTMLElement);

    expect(line("Sales").getByText("1 behind")).toBeInTheDocument();
    expect(line("Sale lines").getAllByText("8,120")).toHaveLength(2);
    expect(within(compare).queryByText("Items sold")).not.toBeInTheDocument();
    expect(line("Units in stock").getByText("3 more")).toBeInTheDocument();
    expect(line("Batches").getByText("Same")).toBeInTheDocument();
    expect(line("Stock at cost").getAllByText(/9,480,000/)).toHaveLength(2);
  });

  it("leaves out stock at cost and the menu for an admin who is not a super admin", async () => {
    const user = userEvent.setup();
    asAdmin("platform_admin", ["view_platform_health"]);
    const { stock } = laptop;
    render(syncDevices({ devices: [{ ...laptop, stock: { ...stock, device_value_sum: undefined, server_value_sum: undefined, value_delta: undefined } }] }));

    await user.click(within(table()).getByRole("button", { name: "Compare Back office laptop with the cloud" }));

    expect(within(table()).queryByRole("rowheader", { name: "Stock at cost" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Actions for/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ask all to report" })).not.toBeInTheDocument();
    expect(request.mock.calls.some(([url]) => String(url).includes("sync-commands"))).toBe(false);
  });

  it("asks every live device to report, one command each, and never a stopped one", async () => {
    const user = userEvent.setup();
    render();

    await user.click(screen.getByRole("button", { name: "Ask all to report" }));

    const asked = request.mock.calls.filter(([, init]) => init?.method === "POST").map(([, init]) => JSON.parse(String(init?.body)).device_id);
    expect(asked).toEqual(["DRX-SAMPLE01", "DRX-SAMPLE03"]);
  });

  it("shows where a report request stands under the last report", () => {
    commands.list = [{ id: "c1", device_id: "DRX-SAMPLE03", action: "send_device_report", status: "pending", table_name: null, record_id: null, result: null, issued_at: null, acted_at: null }];
    render();

    return expect(within(table()).findByText("Asked to report, sends on its next sync")).resolves.toBeInTheDocument();
  });

  it("names a device from the menu, pre-filling its nickname and never the sniffed label", async () => {
    const user = userEvent.setup();
    render(syncDevices({ devices: [device("DRX-1", { device_label: "Chrome on macOS" })] }));

    await user.click(within(table()).getByRole("button", { name: "Actions for Chrome on macOS" }));
    await user.click(await screen.findByRole("menuitem", { name: "Name this device" }));
    const input = await screen.findByRole("textbox", { name: "Device name" });
    expect(input).toHaveValue("");
    expect(input).toHaveAttribute("placeholder", "Chrome on macOS");

    await user.type(input, "Front counter");
    await user.click(screen.getByRole("button", { name: "Save name" }));

    expect(request).toHaveBeenCalledWith("admin/stores/st-1/devices/DRX-1/nickname", { method: "PUT", body: JSON.stringify({ nickname: "Front counter" }) });
  });

  it("clears a nickname by saving it blank", async () => {
    const user = userEvent.setup();
    render(syncDevices({ devices: [device("DRX-1", { device_label: "Front counter", device_nickname: "Front counter" })] }));

    await user.click(within(table()).getByRole("button", { name: "Actions for Front counter" }));
    await user.click(await screen.findByRole("menuitem", { name: "Name this device" }));
    await user.clear(await screen.findByDisplayValue("Front counter"));
    await user.click(screen.getByRole("button", { name: "Save name" }));

    expect(request).toHaveBeenCalledWith("admin/stores/st-1/devices/DRX-1/nickname", { method: "PUT", body: JSON.stringify({ nickname: "" }) });
  });

  it("never shows a device id without a name, even for an unnamed device", () => {
    render(syncDevices({ devices: [device("DRX-NONAME", { device_label: null, user_name: null })] }));

    for (const id of screen.getAllByText("DRX-NONAME")) {
      expect(id.parentElement).toHaveTextContent("Unnamed device");
    }
  });

  it("says an older server can't list devices rather than showing an empty fleet", () => {
    render(undefined, { response: { status: 404 } });

    expect(screen.getByText("This server doesn't list devices yet. It needs the latest server update.")).toBeInTheDocument();
  });

  it("says devices are unavailable for any other failure, without claiming the server is old", () => {
    render(undefined, { response: { status: 500 } });

    expect(screen.getByText("Devices are unavailable for this store right now. Try again later.")).toBeInTheDocument();
    expect(screen.queryByText(/latest server update/)).not.toBeInTheDocument();
  });

  it("ignores Enter while a rename is saving, and opens the rename as a bottom sheet on a phone", async () => {
    const user = userEvent.setup();
    let resolve: (value: unknown) => void = () => undefined;
    request.mockImplementation((url: string) =>
      url.endsWith("/nickname") ? new Promise((done) => (resolve = done)) as never : Promise.resolve({ commands: [] } as never),
    );
    render(syncDevices({ devices: [device("DRX-1", { device_label: "Chrome on macOS" })] }));

    await user.click(within(table()).getByRole("button", { name: "Actions for Chrome on macOS" }));
    await user.click(await screen.findByRole("menuitem", { name: "Name this device" }));
    expect(await screen.findByRole("dialog", { name: "Name this device" })).toHaveClass("max-sm:bottom-0");
    await user.type(screen.getByRole("textbox", { name: "Device name" }), "Front{Enter}{Enter}{Enter}");

    expect(request.mock.calls.filter(([url]) => String(url).endsWith("/nickname"))).toHaveLength(1);
    resolve({});
  });

  it("lists the same devices as cards for a phone", () => {
    render();

    const cards = within(screen.getByRole("list", { name: "Devices" })).getAllByRole("listitem");
    expect(cards).toHaveLength(2);
    expect(within(cards[1]).getByRole("button", { name: "Compare with the cloud" })).toHaveAttribute("aria-expanded", "false");
  });
});

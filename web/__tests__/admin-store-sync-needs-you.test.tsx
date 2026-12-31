import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { storeSyncNeedsYou } from "@/lib/admin/store-sync-needs-you";
import { StoreSyncNeedsYouCard } from "@/components/admin/stores/details/store-sync-needs-you-card";
import { webApiClient } from "@/lib/api/client";
import { asAdmin } from "./helpers/admin-stores";
import { NOW, device, renderWithClient, stuckDevice, summary, syncDevices, waiting, withMoney } from "./helpers/admin-sync-devices";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

const amber = (id: string, delta: number, records: "agrees" | "catching_up" = "agrees") =>
  device(id, {
    records: { verdict: records, tables: [] },
    stock: { verdict: "amber", quantity_delta: delta, batch_delta: 0, device_quantity_sum: 10 + delta, server_quantity_sum: 10 },
  });

const needs = (data = syncDevices()) => {
  const result = storeSyncNeedsYou(data, NOW);
  if (result?.kind !== "needs") throw new Error(`expected needs, got ${result?.kind}`);
  return result.items;
};

describe("storeSyncNeedsYou", () => {
  it("heads a stuck device with its true count and the time of the first refusal", () => {
    const [item] = needs(syncDevices({ devices: [stuckDevice("DRX-SAMPLE01")] }));

    expect(item.title).toBe("Main till: 120 changes stuck since 09:12");
    expect(item.body).toBe(
      "The server refuses a change to products: server error while saving. 94 other changes were waiting to send at its last report. Nothing is lost: it's all saved on the device.",
    );
  });

  it("leaves out the other-changes sentence when everything waiting is stuck, and says 50 or more for an old client's cap", () => {
    const [item] = needs(syncDevices({ devices: [stuckDevice("DRX-1", { queue_depth: 50, stuck_count: 50, truncated: false })] }));

    expect(item.title).toBe("Main till: 50 or more changes stuck since 09:12");
    expect(item.body).not.toMatch(/other change/);
  });

  it("leaves out since when the server never matched a refusal, and dates an older one in full", () => {
    const unmatched = stuckDevice("DRX-1");
    unmatched.waiting!.stuck_items[0].first_refused_at = null;
    expect(needs(syncDevices({ devices: [unmatched] }))[0].title).toBe("Main till: 120 changes stuck");

    const older = stuckDevice("DRX-2");
    older.waiting!.stuck_items[0].first_refused_at = "2026-12-22T19:32:00Z";
    expect(needs(syncDevices({ devices: [older] }))[0].title).toBe("Main till: 120 changes stuck since 22/12/2026 19:32");
  });

  it("groups devices with the same unit difference and only infers no cost price from zero value and batch deltas", () => {
    const [group] = needs(syncDevices({ devices: [withMoney(amber("DRX-2", 3), 100, 100), withMoney(amber("DRX-3", 3, "catching_up"), 50, 50)] }));

    expect(group).toMatchObject({ title: "2 devices show 3 units more than the cloud", askLabel: "Ask both to report", deviceIds: ["DRX-2", "DRX-3"] });
    expect(group.body).toBe(
      "Same number of batches and the same value, so the extra units have no cost price. Ask for a new report first, as one of these devices is still catching up.",
    );
  });

  it("makes no cost price claim without the money keys a non-super admin never receives", () => {
    const [group] = needs(syncDevices({ devices: [amber("DRX-2", -2)] }));

    expect(group.title).toBe("Till -2 shows 2 units fewer than the cloud");
    expect(group.body).toBe("A new report shows whether it still differs.");
  });

  it("keeps different unit differences apart and marks a red one as danger", () => {
    const red = device("DRX-4", { stock: { verdict: "red", quantity_delta: 5, batch_delta: 1 } });
    const items = needs(syncDevices({ devices: [amber("DRX-2", 3), red] }));

    expect(items.map((item) => item.kind === "stock" && item.tone)).toEqual(["warning", "danger"]);
  });

  it("gives a device whose records differ while its stock agrees its own line, so Needs you agrees with the badge", () => {
    const differs = device("DRX-5", {
      device_label: "Back office laptop",
      records: { verdict: "amber", tables: [{ table: "customers", device_rows: 40, server_rows: 42, row_delta: -2, verdict: "diverged" }] },
    });
    const items = needs(syncDevices({ summary: summary({ level: "differs" }), devices: [differs, amber("DRX-6", 3)] }));

    expect(items.map((item) => item.title)).toEqual([
      "Till -6 shows 3 units more than the cloud",
      "Back office laptop: 2 records behind the cloud",
    ]);
    expect(items[1]).toMatchObject({
      kind: "records",
      body: "Its records differed from the cloud at its last report. Compare it in Devices below, then ask for a new report.",
      deviceIds: ["DRX-5"],
      askLabel: "Ask it to report",
    });
  });

  it("leaves a records difference on a device whose stock also differs to the stock line", () => {
    const both = device("DRX-7", { records: { verdict: "amber", tables: [] }, stock: { verdict: "amber", quantity_delta: 1, batch_delta: 0 } });

    expect(needs(syncDevices({ devices: [both] })).map((item) => item.kind)).toEqual(["stock"]);
  });

  it("is all good only at the agrees level, with the hour bucket from the oldest live report", () => {
    const at = (iso: string) => device("DRX-x", { last_report_at: iso });
    const body = (devices = [at("2026-12-24T09:30:00Z")]) => storeSyncNeedsYou(syncDevices({ devices }), NOW);

    expect(body([at("2026-12-24T09:30:00Z"), at("2026-12-24T09:10:00Z"), at("2026-12-24T09:59:00Z")])).toEqual({
      kind: "all_good",
      title: "Every device matches the cloud",
      body: "Nothing is stuck. All 3 devices reported in the last hour.",
    });
    expect(body([at("2026-12-24T06:30:00Z"), at("2026-12-24T09:00:00Z")])).toMatchObject({ body: "Nothing is stuck. All 2 devices reported in the last 4 hours." });
    expect(body([at("2026-12-23T10:00:00Z")])).toMatchObject({ body: "Nothing is stuck. The device reported in the last day." });
    expect(body([at("2026-12-21T10:00:00Z")])).toMatchObject({ body: "Nothing is stuck. The device has reported." });
    expect(storeSyncNeedsYou(syncDevices({ summary: summary({ level: "offline" }) }), NOW)).toBeNull();
    expect(storeSyncNeedsYou(syncDevices({ devices: [] }), NOW)).toBeNull();
    expect(storeSyncNeedsYou(undefined, NOW)).toBeNull();
  });
});

describe("Needs you card", () => {
  const request = vi.spyOn(webApiClient, "request");

  beforeEach(() => {
    request.mockReset();
    request.mockResolvedValue({ id: "cmd-1" } as never);
    asAdmin("super_admin");
    vi.mocked(toast.success).mockClear();
  });

  it("opens The error with the canonical slug, record, change and named device, and copies it", async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    renderWithClient(<StoreSyncNeedsYouCard storeId="st-1" data={syncDevices({ devices: [stuckDevice("DRX-SAMPLE01")] })} now={NOW} />);

    const toggle = screen.getByRole("button", { name: "The error" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");

    expect(screen.getByText("server_error")).toBeInTheDocument();
    expect(screen.getByText("products · 3f2a91c4")).toBeInTheDocument();
    expect(screen.getByText("INSERT, first refused 09:12, tried 47 times")).toBeInTheDocument();
    expect(screen.getByText("DRX-SAMPLE01").parentElement).toHaveTextContent("DRX-SAMPLE01Main till");

    await user.click(screen.getByRole("button", { name: "Copy error" }));
    expect(writeText.mock.calls[0][0]).toContain("Reason: server_error\nTable: products\nRecord ID: 3f2a91c4");
    expect(toast.success).toHaveBeenCalledWith("Copied");
  });

  it("asks every device in a stock group to report, one command each, for a super admin", async () => {
    const user = userEvent.setup();
    renderWithClient(<StoreSyncNeedsYouCard storeId="st-1" data={syncDevices({ devices: [amber("DRX-2", 3), amber("DRX-3", 3)] })} now={NOW} />);

    await user.click(screen.getByRole("button", { name: "Ask both to report" }));

    const bodies = request.mock.calls.filter(([url]) => url === "admin/stores/st-1/sync-commands").map(([, init]) => JSON.parse(String(init?.body)));
    expect(bodies).toEqual([
      { device_id: "DRX-2", action: "send_device_report", table_name: null, record_id: null },
      { device_id: "DRX-3", action: "send_device_report", table_name: null, record_id: null },
    ]);
    expect(toast.success).toHaveBeenCalledWith("Asked 2 devices to report. Each one sends on its next sync.");
  });

  it("hides the ask button from an admin who is not a super admin", () => {
    asAdmin("platform_admin", ["view_platform_health"]);
    renderWithClient(<StoreSyncNeedsYouCard storeId="st-1" data={syncDevices({ devices: [amber("DRX-2", 3)] })} now={NOW} />);

    expect(screen.getByText("Till -2 shows 3 units more than the cloud")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /report/ })).not.toBeInTheDocument();
  });

  it("shows the all-good card when every device agrees", () => {
    renderWithClient(<StoreSyncNeedsYouCard storeId="st-1" data={syncDevices({ devices: [device("DRX-1", { waiting: waiting({ queue_depth: 2 }) })] })} now={NOW} />);

    const card = screen.getByRole("heading", { name: "Every device matches the cloud" }).closest("section") as HTMLElement;
    expect(within(card).getByText("Nothing is stuck. The device reported in the last hour.")).toBeInTheDocument();
  });

  it("renders nothing while the devices are still loading", () => {
    const { container } = renderWithClient(<StoreSyncNeedsYouCard storeId="st-1" data={undefined} now={NOW} />);

    expect(container).toBeEmptyDOMElement();
  });
});

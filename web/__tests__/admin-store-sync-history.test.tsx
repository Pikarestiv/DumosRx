import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StoreSyncLastSevenDays } from "@/components/admin/stores/details/store-sync-last-7-days";
import { StoreSyncRefusalsCard } from "@/components/admin/stores/details/store-sync-refusals-card";
import { lastSevenDays, refusalGroupLine } from "@/lib/admin/sync-history";
import { webApiClient } from "@/lib/api/client";
import type { AdminStoreSyncHealth, SyncFailureRow } from "@/lib/types/admin-platform";
import type { SyncReasonGroup } from "@/lib/types/admin-sync-devices";
import { asAdmin } from "./helpers/admin-stores";
import { NOW, renderWithClient } from "./helpers/admin-sync-devices";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

const request = vi.spyOn(webApiClient, "request");

const group = (over: Partial<SyncReasonGroup> = {}): SyncReasonGroup => ({
  reason: "server_error",
  count: 45,
  tables: ["stock_batches"],
  last_at: "2026-12-22T19:32:00Z",
  device_id: null,
  device_label: null,
  ...over,
});

const health = (over: Partial<AdminStoreSyncHealth> = {}): AdminStoreSyncHealth => ({
  store_name: "Zobia Pharmacy",
  last_sync_at: null,
  daily: [
    { date: "2026-12-24", accepted: 188, refused: 47, conflicted: 0 },
    { date: "2026-12-22", accepted: 600, refused: 0, conflicted: 5 },
    { date: "2026-12-10", accepted: 999, refused: 9, conflicted: 9 },
  ],
  reasons: [group({ reason: "version_conflict", count: 47, tables: ["products"], last_at: "2026-12-24T09:12:00Z", device_id: "DRX-SAMPLE01", device_label: "Main till" }), group()],
  failures: { data: [], meta: { current_page: 1, last_page: 1, total: 0 } },
  ...over,
});

const failure = (id: string): SyncFailureRow => ({
  id,
  table_name: "stock_batches",
  record_id: `b-${id}`,
  operation: "UPDATE",
  reason: "server_error",
  created_at: "2026-12-22T19:32:00Z",
  device_id: "DRX-SAMPLE01",
  device_label: "Main till",
  app_version: "0.0.43",
});

describe("Last 7 days", () => {
  it("fills the seven UTC days with zeros, today first, and drops older days", () => {
    expect(lastSevenDays(health().daily, NOW).map((day) => [day.label, day.accepted, day.refused, day.conflicted])).toEqual([
      ["Today", 188, 47, 0],
      ["Wed 23", 0, 0, 0],
      ["Tue 22", 600, 0, 5],
      ["Mon 21", 0, 0, 0],
      ["Sun 20", 0, 0, 0],
      ["Sat 19", 0, 0, 0],
      ["Fri 18", 0, 0, 0],
    ]);
  });

  it("renders a real table with refused in red only when above zero", () => {
    renderWithClient(<StoreSyncLastSevenDays data={health()} isError={false} now={NOW} />);

    const rows = within(screen.getByRole("table")).getAllByRole("row");
    expect(rows).toHaveLength(8);
    const today = within(screen.getByRole("rowheader", { name: "Today" }).closest("tr") as HTMLElement);
    expect(today.getByText("47")).toHaveClass("text-rose-700");
    const tuesday = within(screen.getByRole("rowheader", { name: "Tue 22" }).closest("tr") as HTMLElement);
    expect(tuesday.getAllByText("0")[0]).not.toHaveClass("text-rose-700");
  });
});

describe("Why changes were refused", () => {
  it("lists a refusal recorded before the server kept the device without inventing one", async () => {
    const user = userEvent.setup();
    request.mockResolvedValue(health({ failures: { data: [{ ...failure("9"), device_id: null, device_label: null, app_version: null }], meta: { current_page: 1, last_page: 1, total: 1 } } }) as never);
    renderWithClient(<StoreSyncRefusalsCard storeId="st-1" data={health()} isError={false} stuckChanges={0} now={NOW} />);

    await user.click(screen.getByRole("button", { name: "See Server error while saving" }));
    const dialog = await screen.findByRole("dialog");

    expect(await within(dialog).findByText("stock_batches · b-9")).toBeInTheDocument();
    expect(within(dialog).queryByText(/DRX-/)).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/Unnamed device/)).not.toBeInTheDocument();
  });

  beforeEach(() => {
    request.mockReset();
    asAdmin("super_admin");
  });

  it("words each group line with its tables, device and last time", () => {
    expect(refusalGroupLine(group(), NOW)).toBe("Stock batches, last on Tue 22 at 19:32");
    expect(refusalGroupLine(health().reasons![0], NOW)).toBe("Products, from Main till, last today at 09:12");
    expect(refusalGroupLine(group({ tables: ["sale_items", "stock_batches"], device_id: "DRX-9" }), NOW)).toBe(
      "Sale lines, stock batches, from Unnamed device, last on Tue 22 at 19:32",
    );
  });

  it("lists the groups with their plain names", () => {
    renderWithClient(<StoreSyncRefusalsCard storeId="st-1" data={health()} isError={false} stuckChanges={120} now={NOW} />);

    expect(screen.getByText("Last 7 days, conflicts included")).toBeInTheDocument();
    expect(screen.getByText("Another device changed it first")).toBeInTheDocument();
    expect(screen.getByText("Server error while saving")).toBeInTheDocument();
  });

  it.each([
    [[], 0, "None in the last 7 days."],
    [[group({ count: 2 })], 0, "2 in the last 7 days. Nothing is stuck now."],
  ])("says %s refusals plainly when nothing is stuck", (reasons, stuck, text) => {
    renderWithClient(<StoreSyncRefusalsCard storeId="st-1" data={health({ reasons })} isError={false} stuckChanges={stuck} now={NOW} />);

    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.queryByText(/went through/)).not.toBeInTheDocument();
  });

  it("tells an older server's admin it can't group refusals instead of claiming there are none", () => {
    renderWithClient(<StoreSyncRefusalsCard storeId="st-1" data={health({ reasons: undefined })} isError={false} stuckChanges={0} now={NOW} />);

    expect(screen.getByText("This server doesn't group refusals yet. It needs the latest server update.")).toBeInTheDocument();
    expect(screen.queryByText("None in the last 7 days.")).not.toBeInTheDocument();
  });

  it("opens one reason's refusals 50 a page with Copy error on each, and pages through them", async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    request.mockImplementation((url: string) =>
      Promise.resolve(
        health({
          failures: {
            data: url.includes("page=2") ? [failure("51")] : [failure("1"), failure("2")],
            meta: { current_page: url.includes("page=2") ? 2 : 1, last_page: 2, total: 51 },
          },
        }) as never,
      ),
    );
    renderWithClient(<StoreSyncRefusalsCard storeId="st-1" data={health()} isError={false} stuckChanges={0} now={NOW} />);

    await user.click(screen.getByRole("button", { name: "See Server error while saving" }));

    const dialog = await screen.findByRole("dialog", { name: "Server error while saving" });
    expect(within(dialog).getByText("All recorded refusals with this reason, newest first, not only the last 7 days.")).toBeInTheDocument();
    expect(request).toHaveBeenCalledWith("admin/sync/stores/st-1?page=1&reason=server_error");
    expect(await within(dialog).findAllByRole("listitem")).toHaveLength(2);
    expect(within(dialog).getAllByText("DRX-SAMPLE01")[0].parentElement).toHaveTextContent("Main till");

    await user.click(within(dialog).getAllByRole("button", { name: "Copy error" })[0]);
    expect(writeText.mock.calls[0][0]).toContain("Record ID: b-1\nDevice ID: DRX-SAMPLE01 (Main till)\nApp version: 0.0.43");

    await user.click(within(dialog).getByRole("button", { name: "Next" }));
    expect(await within(dialog).findByText("stock_batches · b-51")).toBeInTheDocument();
    expect(request).toHaveBeenCalledWith("admin/sync/stores/st-1?page=2&reason=server_error");
  });
});

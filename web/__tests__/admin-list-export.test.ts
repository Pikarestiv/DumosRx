import { beforeEach, describe, expect, it, vi } from "vitest";

import { exportAllStores } from "@/lib/admin-store-export";
import { exportAllUsers } from "@/lib/admin-user-export";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));

vi.mock("@/lib/api/client", () => ({ webApiClient: { request } }));

const RealURL = URL;
const parse = (url: string) => new RealURL(`https://x/${url}`);
const savedCsv: string[] = [];

const storeRow = (n: number, name = `Store ${n}`) => ({
  id: `s${n}`, name, owner: "Ada", email: "ada@dumosrx.com", plan: "pro", status: "Active", date: "Jan 02, 2026",
  device_id: n === 1 ? "DRX-AAA" : n === 2 ? "DRX-BBB" : null, device_label: n === 1 ? "Front till" : null,
});

const pageOf = <T,>(rows: T[], page: number, lastPage: number) => ({ rows, meta: { current_page: page, last_page: lastPage, total: 0, per_page: 50 } });

describe("admin list exports fetch every matching row, not the visible page", () => {
  beforeEach(() => {
    request.mockReset();
    savedCsv.length = 0;
    vi.stubGlobal("URL", { createObjectURL: vi.fn(() => "blob:test"), revokeObjectURL: vi.fn() });
    vi.stubGlobal(
      "Blob",
      class {
        constructor(parts: string[]) {
          savedCsv.push(parts.join(""));
        }
      },
    );
  });

  it("walks every export page with the list's filters and writes one CSV with all rows", async () => {
    request.mockImplementation((url: string) => {
      const page = Number(parse(url).searchParams.get("page"));
      const rows = page === 1 ? Array.from({ length: 50 }, (_, i) => storeRow(i + 1)) : [storeRow(51, "=HYPERLINK(\"x\")")];
      return Promise.resolve(pageOf(rows, page, 2));
    });

    const count = await exportAllStores({ tab: "need_you", search: "Kano", status: "quiet", plan: "", manager: "none", sort: "name" });

    expect(count).toBe(51);
    const urls = request.mock.calls.map(([url]) => parse(url));
    expect(urls.map((url) => url.pathname)).toEqual(["/admin/stores/export", "/admin/stores/export"]);
    expect(urls.map((url) => url.searchParams.get("page"))).toEqual(["1", "2"]);
    expect(urls.every((url) => url.searchParams.get("search") === "Kano" && url.searchParams.get("tab") === "need_you" && url.searchParams.get("operating_status") === "quiet" && url.searchParams.get("manager") === "none" && url.searchParams.get("sort") === "name")).toBe(true);
    expect(urls[0].searchParams.has("plan")).toBe(false);
    const lines = savedCsv[0].split("\n");
    expect(lines).toHaveLength(52);
    expect(lines[51]).toContain(`"'=HYPERLINK(""x"")"`);
    expect(lines[0]).toContain(`"Device ID","Device name"`);
    expect(lines[1]).toContain(`"DRX-AAA","Front till"`);
    expect(lines[2]).toContain(`"DRX-BBB","Unnamed device"`);
    expect(lines[3]).toContain(`"",""`);
  });

  it("adds the store status, town, phone and 30-day money columns, blank when the server sent none", async () => {
    request.mockResolvedValue(pageOf([
      { ...storeRow(1), location: "Owerri", owner_phone: "0800 000 0011", sales_30d_amount: "₦3,214,500", stock_at_cost: "₦9,480,000",
        operating_status: { key: "quiet", label: "Quiet", display_label: "Quiet", needs_rank: 2, computed_at: "2026-12-24T09:00:00Z" } },
      { ...storeRow(2), status: "Suspended", operating_status: { key: "selling", label: "Selling", display_label: "Suspended", needs_rank: 4, computed_at: "2026-12-24T09:00:00Z" } },
      storeRow(3),
    ], 1, 1));

    await exportAllStores({ tab: "all" });

    const lines = savedCsv[0].split("\n");
    expect(lines[0]).toContain(`"Store status","Town","Phone","Sales, 30 days","Stock at cost"`);
    expect(lines[1]).toContain(`"Quiet","Owerri","0800 000 0011","₦3,214,500","₦9,480,000"`);
    expect(lines[2]).toContain(`"Suspended","","","",""`);
    expect(lines[3]).toContain(`"Not checked yet","","","",""`);
  });

  it("writes nothing and reports zero when no row matches", async () => {
    request.mockResolvedValue(pageOf([], 1, 1));

    expect(await exportAllStores({ tab: "all", search: "" })).toBe(0);
    expect(savedCsv).toHaveLength(0);
  });

  it("exports users with the tab's account type and role filter across pages", async () => {
    request.mockImplementation((url: string) => {
      const page = Number(parse(url).searchParams.get("page"));
      return Promise.resolve(pageOf([{ id: `u${page}`, name: "A", email: `u${page}@x.com`, role: "Store Owner", store: "S", status: "Active" }], page, 3));
    });

    expect(await exportAllUsers({ search: "", role: "", accountType: "owners" })).toBe(3);
    const urls = request.mock.calls.map(([url]) => parse(url));
    expect(urls.map((url) => url.pathname)).toEqual(["/admin/users/export", "/admin/users/export", "/admin/users/export"]);
    expect(urls.every((url) => url.searchParams.get("account_type") === "owners")).toBe(true);
    expect(savedCsv[0].split("\n")).toHaveLength(4);
  });
});

describe("listExportError", () => {
  it("tells the admin to wait when the export is rate limited and gives a generic retry otherwise", async () => {
    const { listExportError } = await import("@/lib/admin-list-export");

    expect(listExportError({ response: { status: 429 } })).toMatch(/wait a minute/i);
    expect(listExportError(new Error("boom"))).toBe("The export failed. Try again.");
  });
});

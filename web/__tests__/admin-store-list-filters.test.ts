import { describe, expect, it } from "vitest";
import {
  parseStoreListFilters,
  storeListApiQuery,
  storeListFiltersToParams,
  STORE_LIST_DEFAULTS,
} from "@/lib/admin/store-list-filters";

const parse = (qs: string) => parseStoreListFilters(new URLSearchParams(qs));

describe("store list URL filters", () => {
  it("defaults to the All tab sorted by needs you first on page 1", () => {
    expect(parse("")).toEqual(STORE_LIST_DEFAULTS);
    expect(STORE_LIST_DEFAULTS).toMatchObject({ tab: "all", sort: "needs_you", page: 1, search: "", status: "", plan: "", manager: "" });
  });

  it("reads every known value back", () => {
    expect(parse("tab=need_you&search=%20Owerri%20&status=suspended&plan=pro&manager=7c1f0a52-2f4b&sort=name&page=3")).toEqual({
      tab: "need_you",
      search: "Owerri",
      status: "suspended",
      plan: "pro",
      manager: "7c1f0a52-2f4b",
      sort: "name",
      page: 3,
    });
  });

  it("falls back to defaults for unknown or hostile values", () => {
    expect(parse("tab=deleted&status=happy&plan=gold&sort=revenue&page=-2&manager=%3Cscript%3E")).toEqual(STORE_LIST_DEFAULTS);
    for (const page of ["abc", "0", "1e20", "9".repeat(30), "100001"]) {
      expect(parse(`page=${page}`).page).toBe(1);
    }
  });

  it("honours the header's ?search= deep link and caps its length", () => {
    expect(parse("search=DRX-AAA").search).toBe("DRX-AAA");
    expect(parse(`search=${"a".repeat(150)}`).search).toHaveLength(100);
  });

  it("writes only the values that differ from the defaults", () => {
    expect(storeListFiltersToParams(STORE_LIST_DEFAULTS).toString()).toBe("");
    const params = storeListFiltersToParams({ ...STORE_LIST_DEFAULTS, tab: "trial", manager: "none", sort: "created_at", page: 2 });
    expect(Object.fromEntries(params)).toEqual({ tab: "trial", manager: "none", sort: "created_at", page: "2" });
  });

  it("round-trips through the URL", () => {
    const filters = { tab: "archived", search: "Kano", status: "quiet", plan: "starter", manager: "u-9", sort: "name", page: 4 } as const;
    expect(parse(storeListFiltersToParams(filters).toString())).toEqual(filters);
  });
});

describe("store list API query", () => {
  it("sends the tab, sort and filters under the server's names", () => {
    const query = storeListApiQuery({ ...STORE_LIST_DEFAULTS, search: "0800", status: "sync_failing", plan: "pro", manager: "none", page: 2 });
    expect(Object.fromEntries(query)).toEqual({
      page: "2",
      tab: "all",
      search: "0800",
      operating_status: "sync_failing",
      plan: "pro",
      manager: "none",
      sort: "needs_you",
    });
  });

  it("sorts names A to Z and newest first", () => {
    expect(storeListApiQuery({ ...STORE_LIST_DEFAULTS, sort: "name" }).get("direction")).toBe("asc");
    const newest = storeListApiQuery({ ...STORE_LIST_DEFAULTS, sort: "created_at" });
    expect(newest.get("sort")).toBe("created_at");
    expect(newest.get("direction")).toBe("desc");
  });

  it("leaves the tab and sort out when the caller gives none, so the server keeps its old behaviour", () => {
    expect(Object.fromEntries(storeListApiQuery({ search: "Kano" }))).toEqual({ page: "1", search: "Kano" });
  });
});

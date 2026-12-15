import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";
import { STORAGE_KEYS } from "@/lib/storage-keys";

const getNafdacCatalogPageMock = vi.hoisted(() => vi.fn());

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

vi.mock("@/lib/api/client", () => ({
  apiClient: {
    getNafdacCatalogPage: getNafdacCatalogPageMock,
  },
}));

describe("NAFDAC local catalog schema, delta sync, and lookup", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let catalog: typeof import("@/lib/db/queries/nafdac-catalog");

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    catalog = await import("@/lib/db/queries/nafdac-catalog");
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({
      locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm"),
    });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    const { runSchemaMigrations, makeSqlJsAdapter } = await import(
      "@/lib/db/schema-migrations"
    );
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
  });

  beforeEach(() => {
    db.run("DELETE FROM nafdac_catalog;");
    localStorage.clear();
    getNafdacCatalogPageMock.mockReset();
  });

  function makeRow(id: number, version = 1, overrides: Partial<Record<string, unknown>> = {}) {
    return {
      greenbook_product_id: id,
      product_name: `Product ${id}`,
      normalized_name: `product ${id}`,
      registration_number: `A4-${1000 + id}`,
      normalized_nrn: `A4${1000 + id}`,
      category: "Drugs",
      active_ingredients: "Paracetamol",
      strength: "500 mg",
      dosage_form: "Tablet",
      route: "Oral",
      pack_size: "1 x 10",
      manufacturer_name: "Emzor Pharmaceuticals",
      applicant_name: "Emzor Pharmaceuticals",
      marketing_category: "OTC",
      atc_code: "N02BE01",
      status: "Active",
      catalog_version: version,
      ...overrides,
    };
  }

  it("normalizes registration numbers across hyphens, spaces, and NRN/NAFDAC REG. NO. prefixes", () => {
    expect(catalog.normalizeNrn("A4-100160")).toBe("A4100160");
    expect(catalog.normalizeNrn("a4100160")).toBe("A4100160");
    expect(catalog.normalizeNrn("NRN: A4 100160")).toBe("A4100160");
    expect(catalog.normalizeNrn("NAFDAC 04-1234")).toBe("041234");
    expect(catalog.normalizeNrn("NAFDAC REG. NO.: B4-7788")).toBe("B47788");
    expect(catalog.normalizeNrn("Reg No: 04 9123")).toBe("049123");
  });

  it("pins snapshot_version across pages, self-heals empty SQLite with stale localStorage, and handles version resets", async () => {
    localStorage.setItem(STORAGE_KEYS.nafdacCatalogVersion, "3");

    getNafdacCatalogPageMock
      .mockResolvedValueOnce({
        version: 3,
        has_more: true,
        next_after_id: 10,
        items: [makeRow(10, 3, { product_name: "AG Spironolactone", normalized_name: "ag spironolactone", registration_number: "A4-100160", normalized_nrn: "A4100160" })],
      })
      .mockResolvedValueOnce({
        version: 3,
        has_more: false,
        next_after_id: null,
        items: [makeRow(20, 3, { product_name: "Emzor Paracetamol", normalized_name: "emzor paracetamol", registration_number: "04-1234", normalized_nrn: "041234" })],
      });

    const first = await catalog.syncNafdacCatalogFromServer();
    expect(first).toEqual({ synced: 2, version: 3 });
    expect(getNafdacCatalogPageMock).toHaveBeenNthCalledWith(1, {
      since: undefined,
      afterId: undefined,
      perPage: 1000,
      snapshotVersion: undefined,
    });
    expect(getNafdacCatalogPageMock).toHaveBeenNthCalledWith(2, {
      since: undefined,
      afterId: 10,
      perPage: 1000,
      snapshotVersion: 3,
    });

    getNafdacCatalogPageMock.mockResolvedValueOnce({
      version: 3,
      has_more: false,
      next_after_id: null,
      items: [],
    });

    const second = await catalog.syncNafdacCatalogFromServer();
    expect(second).toEqual({ synced: 0, version: 3 });
    expect(getNafdacCatalogPageMock).toHaveBeenLastCalledWith({
      since: 3,
      afterId: undefined,
      perPage: 1000,
      snapshotVersion: undefined,
    });

    getNafdacCatalogPageMock.mockResolvedValueOnce({
      version: 1,
      reset: true,
      has_more: false,
      next_after_id: null,
      items: [makeRow(99, 1)],
    });

    const afterRollback = await catalog.syncNafdacCatalogFromServer();
    expect(afterRollback).toEqual({ synced: 1, version: 1 });
    const remainingIds = await core.query<{ greenbook_product_id: number }>(
      "SELECT greenbook_product_id FROM nafdac_catalog ORDER BY greenbook_product_id",
    );
    expect(remainingIds.map((r) => r.greenbook_product_id)).toEqual([99]);
    expect(localStorage.getItem(STORAGE_KEYS.nafdacCatalogVersion)).toBe("1");
  });

  it("batches >50 rows cleanly and resumes interrupted multi-page sync from saved cursor", async () => {
    const batchOf65 = Array.from({ length: 65 }, (_, idx) => makeRow(idx + 1, 2));

    getNafdacCatalogPageMock
      .mockResolvedValueOnce({
        version: 2,
        has_more: true,
        next_after_id: 65,
        items: batchOf65,
      })
      .mockRejectedValueOnce(new Error("Network dropped"));

    await expect(catalog.syncNafdacCatalogFromServer()).rejects.toThrow("Network dropped");
    expect(localStorage.getItem(STORAGE_KEYS.nafdacCatalogVersion)).toBeNull();

    getNafdacCatalogPageMock.mockResolvedValueOnce({
      version: 2,
      has_more: false,
      next_after_id: null,
      items: [makeRow(66, 2)],
    });

    const resumed = await catalog.syncNafdacCatalogFromServer();
    expect(resumed).toEqual({ synced: 1, version: 2 });
    expect(getNafdacCatalogPageMock).toHaveBeenLastCalledWith({
      since: undefined,
      afterId: 65,
      perPage: 1000,
      snapshotVersion: 2,
    });

    const countRow = await core.query<{ cnt: number }>("SELECT COUNT(*) AS cnt FROM nafdac_catalog");
    expect(Number(countRow[0]?.cnt)).toBe(66);
    expect(localStorage.getItem(STORAGE_KEYS.nafdacCatalogVersion)).toBe("2");
  });

  it("matches NRN without hyphens, prioritizes Active status, and searches by name offline", async () => {
    await catalog.upsertNafdacCatalogItems([
      makeRow(1, 1, {
        product_name: "Old Pack",
        normalized_name: "old pack",
        registration_number: "A4-1234",
        normalized_nrn: "A41234",
        status: "Expired",
      }),
      makeRow(2, 1, {
        product_name: "Active Pack",
        normalized_name: "active pack",
        registration_number: "A4-1234",
        normalized_nrn: "A41234",
        status: "Active",
      }),
    ]);

    const nrnMatches = await catalog.lookupNafdacByNrn("a41234");
    expect(nrnMatches.map((m) => m.greenbook_product_id)).toEqual([2, 1]);

    const nameMatches = await catalog.searchNafdacCatalog("active pack");
    expect(nameMatches.map((m) => m.registration_number)).toEqual(["A4-1234"]);
  });
});

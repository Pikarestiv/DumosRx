import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";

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

  it("normalizes registration numbers across hyphens, spaces, and NRN/NAFDAC prefixes", () => {
    expect(catalog.normalizeNrn("A4-100160")).toBe("A4100160");
    expect(catalog.normalizeNrn("a4100160")).toBe("A4100160");
    expect(catalog.normalizeNrn("NRN: A4 100160")).toBe("A4100160");
    expect(catalog.normalizeNrn("NAFDAC 04-1234")).toBe("041234");
  });

  it("paginates Greenbook pages into SQLite and skips work on subsequent up-to-date syncs", async () => {
    getNafdacCatalogPageMock
      .mockResolvedValueOnce({
        version: 3,
        has_more: true,
        next_after_id: 10,
        items: [
          {
            greenbook_product_id: 10,
            product_name: "AG Spironolactone",
            normalized_name: "ag spironolactone",
            registration_number: "A4-100160",
            normalized_nrn: "A4100160",
            category: "Drugs",
            active_ingredients: "Spironolactone",
            strength: "25 mg",
            dosage_form: "Tablet",
            route: "Oral",
            pack_size: "1 x 500",
            manufacturer_name: "Alpa Laboratories Limited",
            applicant_name: "AnnyGod Pharmaceutical",
            marketing_category: "Prescription-only Medicine (POM)",
            atc_code: "C03DA01",
            status: "Active",
            catalog_version: 3,
          },
        ],
      })
      .mockResolvedValueOnce({
        version: 3,
        has_more: false,
        next_after_id: null,
        items: [
          {
            greenbook_product_id: 20,
            product_name: "Emzor Paracetamol",
            normalized_name: "emzor paracetamol",
            registration_number: "04-1234",
            normalized_nrn: "041234",
            category: "Drugs",
            active_ingredients: "Paracetamol",
            strength: "500 mg",
            dosage_form: "Tablet",
            route: "Oral",
            pack_size: "10 x 10",
            manufacturer_name: "Emzor Pharmaceuticals",
            applicant_name: "Emzor Pharmaceuticals",
            marketing_category: "Over-the-Counter (OTC)",
            atc_code: "N02BE01",
            status: "Active",
            catalog_version: 3,
          },
        ],
      });

    const first = await catalog.syncNafdacCatalogFromServer();
    expect(first).toEqual({ synced: 2, version: 3 });
    expect(getNafdacCatalogPageMock).toHaveBeenNthCalledWith(1, {
      since: undefined,
      afterId: undefined,
      perPage: 1000,
    });
    expect(getNafdacCatalogPageMock).toHaveBeenNthCalledWith(2, {
      since: undefined,
      afterId: 10,
      perPage: 1000,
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
    });
  });

  it("matches NRN without hyphens, prioritizes Active status, and searches by name offline", async () => {
    await catalog.upsertNafdacCatalogItems([
      {
        greenbook_product_id: 1,
        product_name: "Old Pack",
        normalized_name: "old pack",
        registration_number: "A4-1234",
        normalized_nrn: "A41234",
        category: "Drugs",
        active_ingredients: "Ibuprofen",
        strength: "200 mg",
        dosage_form: "Tablet",
        route: "Oral",
        pack_size: "1 x 10",
        manufacturer_name: "Maker A",
        applicant_name: "Maker A",
        marketing_category: "OTC",
        atc_code: null,
        status: "Expired",
        catalog_version: 1,
      },
      {
        greenbook_product_id: 2,
        product_name: "Active Pack",
        normalized_name: "active pack",
        registration_number: "A4-1234",
        normalized_nrn: "A41234",
        category: "Drugs",
        active_ingredients: "Ibuprofen",
        strength: "400 mg",
        dosage_form: "Tablet",
        route: "Oral",
        pack_size: "2 x 10",
        manufacturer_name: "Maker A",
        applicant_name: "Maker A",
        marketing_category: "OTC",
        atc_code: null,
        status: "Active",
        catalog_version: 1,
      },
    ]);

    const nrnMatches = await catalog.lookupNafdacByNrn("a41234");
    expect(nrnMatches.map((m) => m.greenbook_product_id)).toEqual([2, 1]);

    const nameMatches = await catalog.searchNafdacCatalog("active pack");
    expect(nameMatches.map((m) => m.registration_number)).toEqual(["A4-1234"]);
  });
});

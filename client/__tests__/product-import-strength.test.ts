import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";

import { detectColumnMapping, mapRowToProduct } from "@/lib/utils/product-import-export";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

describe("size column mapping", () => {
  it.each(["Size", "Strength", "Size / Strength", "Strength / Size"])("auto-detects %s", (header) => {
    expect(detectColumnMapping(["Product Name", header])[header]).toBe("strength");
  });

  it("maps a row's size cell onto strength and leaves a blank one undefined", () => {
    const mapping = { Name: "name", Size: "strength" } as const;
    expect(mapRowToProduct({ Name: "Zolat", Size: " 200MG " }, { ...mapping })?.strength).toBe("200MG");
    expect(mapRowToProduct({ Name: "Zolat", Size: "" }, { ...mapping })?.strength).toBeUndefined();
  });
});

describe("importProductRows size handling", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let importProductRows: typeof import("@/lib/db/queries/product-import").importProductRows;

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    ({ importProductRows } = await import("@/lib/db/queries/product-import"));

    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({
      locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm"),
    });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    core.__setDatabaseForTesting(db);
  });

  beforeEach(() => {
    db.run(`
      DELETE FROM products; DELETE FROM categories; DELETE FROM suppliers;
      DELETE FROM stock_batches; DELETE FROM stock_movements; DELETE FROM _sync_queue;
    `);
  });

  const strengthOf = (name: string) =>
    db.exec(`SELECT strength FROM products WHERE name = '${name}'`)[0].values[0][0];

  it("saves the size on a new product", async () => {
    await importProductRows([{ name: "Body Treat Lotion", sellingPrice: 6200, strength: "350ML" }]);

    expect(strengthOf("body treat lotion")).toBe("350ML");
  });

  it("fills a matched product's size, but a blank cell never erases it", async () => {
    await importProductRows([{ name: "Zolat", sellingPrice: 100, strength: "200MG" }]);

    await importProductRows([{ name: "Zolat", sellingPrice: 120, strength: "400MG" }]);
    expect(strengthOf("zolat")).toBe("400MG");

    await importProductRows([{ name: "Zolat", sellingPrice: 130 }]);
    expect(strengthOf("zolat")).toBe("400MG");
  });
});

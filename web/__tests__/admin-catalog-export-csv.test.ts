import { describe, it, expect, vi, afterEach } from "vitest";
import { webApiClient } from "@/lib/api/client";
import { buildCatalogCsv } from "@/lib/catalog-csv";
import { fetchCatalogExportRows, type CatalogExportRow } from "@/lib/catalog-export";
import type { CatalogFilters } from "@/lib/types/admin-catalog";

const parseCsv = (text: string): string[][] => {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted && char === '"' && text[i + 1] === '"') {
      field += '"';
      i++;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (!quoted && char === ",") {
      row.push(field);
      field = "";
    } else if (!quoted && char === "\r" && text[i + 1] === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      i++;
    } else {
      field += char;
    }
  }
  return rows;
};

const bytes = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());
const text = async (blob: Blob) => new TextDecoder("utf-8", { ignoreBOM: true }).decode(await bytes(blob));

const filters: CatalogFilters = { search: "", missing: "", status: "active", source: "", page: 1, perPage: 50 };

describe("catalog CSV writer", () => {
  afterEach(() => vi.restoreAllMocks());

  it("writes a BOM, CRLF rows and round-trips hostile, quoted, multi-line and unicode names", async () => {
    const columns = ["brand", "stores", "store_count", "price_min", "price_avg"];
    const hostile = ['=HYPERLINK("http://evil","x")', "+1+1", "-2", "@SUM(A1)", "\t=cmd", "\r=cmd", " =cmd", "  +1", "\n=cmd", "\uFEFF=cmd"];
    const rows: CatalogExportRow[] = [
      ...hostile.map((brand) => ({ brand, stores: null, store_count: 0, price_min: null, price_avg: null })),
      { brand: 'Panadol, "Extra"\r\nStrong', stores: "Ọjà Store; Café ₦", store_count: 12, price_min: "-5.10", price_avg: "1234.5" },
    ];

    const blob = buildCatalogCsv(columns, rows);
    const raw = await text(blob);

    expect([...(await bytes(blob)).slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(raw.endsWith("\r\n")).toBe(true);
    const parsed = parseCsv(raw.slice(1));
    expect(parsed[0]).toEqual(columns);
    expect(parsed.slice(1, 11).map((cells) => cells[0])).toEqual(hostile.map((brand) => `'${brand}`));
    expect(parsed[11]).toEqual(['Panadol, "Extra"\r\nStrong', "Ọjà Store; Café ₦", "12", "-5.10", "1234.50"]);
    expect(parsed[1]).toEqual(["'=HYPERLINK(\"http://evil\",\"x\")", "", "0", "", ""]);
    expect(parsed).toHaveLength(12);
    expect(raw).toContain(',12,-5.10,1234.50\r\n');
  });

  it("assembles 2,500 rows from five pages in order with no gaps or duplicates", async () => {
    const ids = Array.from({ length: 2500 }, (_, i) => `v${String(i).padStart(5, "0")}`);
    const pageOf = (n: number) => ids.slice(n * 500, n * 500 + 500).map((variant_id) => ({ variant_id, brand: `Brand ${variant_id}`, store_count: 1 }));
    const request = vi.spyOn(webApiClient, "request").mockImplementation((_url, init) => {
      const body = (init as { body: { after?: string } }).body;
      const index = body.after ? (ids.indexOf(body.after) + 1) / 500 : 0;
      return Promise.resolve({ export_id: "e1", columns: ["variant_id", "brand", "store_count"], rows: pageOf(index), next_after: index < 4 ? ids[index * 500 + 499] : null, total_estimate: 2500 } as never);
    });
    const progress: number[] = [];

    const { columns, rows } = await fetchCatalogExportRows(filters, { format: "csv", includePriceStats: false, includeStoreNames: false }, new AbortController().signal, (p) => progress.push(p.fetched));
    const parsed = parseCsv((await text(buildCatalogCsv(columns, rows))).slice(1));

    expect(request).toHaveBeenCalledTimes(5);
    expect(progress).toEqual([500, 1000, 1500, 2000, 2500]);
    expect(parsed.slice(1).map((cells) => cells[0])).toEqual(ids);
    expect(new Set(parsed.slice(1).map((cells) => cells[0])).size).toBe(2500);
  });
});

import { describe, it, expect } from "vitest";
import { classifyDuplicateRows, findInFileDuplicates } from "@/lib/db/queries/product-import";
import type { ProductImportRow } from "@/lib/utils/product-import-export";

describe("findInFileDuplicates", () => {
  it("flags two rows with the same name and category", () => {
    const rows: ProductImportRow[] = [
      { name: "PARACETAMOL", category: "DRUGS" },
      { name: "paracetamol", category: "drugs" }, // case-insensitive match
      { name: "IBUPROFEN", category: "DRUGS" },
    ];
    expect(findInFileDuplicates(rows)).toEqual([[0, 1]]);
  });

  it("does not flag the same name in different categories", () => {
    const rows: ProductImportRow[] = [
      { name: "PARACETAMOL", category: "DRUGS" },
      { name: "PARACETAMOL", category: "OTC" },
    ];
    expect(findInFileDuplicates(rows)).toEqual([]);
  });

  it("flags same-name rows when no category was mapped at all", () => {
    const rows: ProductImportRow[] = [
      { name: "PARACETAMOL" },
      { name: "PARACETAMOL" },
    ];
    expect(findInFileDuplicates(rows)).toEqual([[0, 1]]);
  });
});

describe("classifyDuplicateRows", () => {
  it("treats repeated rows with different expiry or quantity as separate batches", () => {
    const report = classifyDuplicateRows([
      { name: "Dettol 75ML", quantity: 6, sellingPrice: 2000, expiryDate: "2029-10-26" },
      { name: "Dettol 75ML", quantity: 10, sellingPrice: 2000, expiryDate: "2029-07-26" },
    ]);

    expect(report).toEqual({ batchNames: ["Dettol 75ML"], exactCopyIndexes: [] });
  });

  it("flags a row identical to an earlier one as an exact copy, not a batch", () => {
    const row: ProductImportRow = { name: "Gold Skin", quantity: 2, costPrice: 800, sellingPrice: 1000, expiryDate: "2027-10-01" };

    const report = classifyDuplicateRows([row, { ...row }]);

    expect(report).toEqual({ batchNames: [], exactCopyIndexes: [1] });
  });

  it("reports both when a product has two real batches and one pasted copy", () => {
    const a: ProductImportRow = { name: "Soap", quantity: 1, expiryDate: "2027-01-01" };
    const b: ProductImportRow = { name: "Soap", quantity: 3, expiryDate: "2028-01-01" };

    const report = classifyDuplicateRows([a, b, { ...b }]);

    expect(report).toEqual({ batchNames: ["Soap"], exactCopyIndexes: [2] });
  });

  it("finds a whole file pasted twice", () => {
    const once: ProductImportRow[] = [
      { name: "A", quantity: 1, sellingPrice: 100 },
      { name: "B", quantity: 2, sellingPrice: 200 },
      { name: "C", quantity: 3, sellingPrice: 300 },
    ];

    const report = classifyDuplicateRows([...once, ...once.map((r) => ({ ...r }))]);

    expect(report.exactCopyIndexes).toEqual([3, 4, 5]);
    expect(report.batchNames).toEqual([]);
  });

  it("reports nothing when no name repeats", () => {
    expect(classifyDuplicateRows([{ name: "A" }, { name: "B" }])).toEqual({ batchNames: [], exactCopyIndexes: [] });
  });
});

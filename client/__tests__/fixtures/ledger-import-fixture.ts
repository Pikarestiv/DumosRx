import ExcelJS from "exceljs";

export const LEDGER_HEADERS = [
  "Product Name",
  "Category",
  "Cost Price",
  "Selling Price",
  "Stock Quantity",
  "Expiry Date",
  "Size",
  "Barcode",
  "Shelf",
  "Needs Review",
  "Comments",
  "S/N",
  "Source Folder",
  "Source Image",
  "Original expiry text",
] as const;

export interface LedgerFixtureRow {
  "Product Name"?: string;
  Category?: string;
  "Cost Price"?: number | string;
  "Selling Price"?: number | string;
  "Stock Quantity"?: number | string;
  "Expiry Date"?: Date | string;
  Size?: string;
  Barcode?: string;
  Shelf?: string;
  "Needs Review"?: string;
  Comments?: string;
  "S/N"?: number;
  "Source Folder"?: string;
  "Source Image"?: string;
  "Original expiry text"?: string;
}

const utcDate = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));

function buildRows(): LedgerFixtureRow[] {
  const rows: LedgerFixtureRow[] = [];
  const categories = ["Analgesics", "Antibiotics", "Vitamins", "Skincare", "Antimalarials"];

  // 55 unique baseline products (with ~10 blank expiries, ~4 blank cost/price, ~5 blank qty)
  for (let i = 1; i <= 55; i++) {
    const exp = i <= 10 ? undefined : utcDate(2028 + (i % 3), ((i - 1) % 12) + 1, 15);
    const cost = i <= 4 ? undefined : 500 + i * 25;
    const sell = i <= 4 ? undefined : 750 + i * 35;
    const qty = i >= 11 && i <= 15 ? undefined : (i % 20) + 2;
    rows.push({
      "Product Name": `Invented Med ${String(i).padStart(2, "0")}`,
      Category: categories[i % categories.length],
      "Cost Price": cost,
      "Selling Price": sell,
      "Stock Quantity": qty,
      "Expiry Date": exp,
      Size: i % 3 === 0 ? "500mg" : "100ml",
      Shelf: `A${(i % 5) + 1}`,
      "S/N": i,
      "Original expiry text": exp ? "valid" : "",
    });
  }

  // 8 names repeated 2-3 times with different expiries (17 rows)
  for (let b = 1; b <= 8; b++) {
    const name = `Multi Batch Med ${b}`;
    rows.push({
      "Product Name": name,
      Category: "Antibiotics",
      "Cost Price": 1200,
      "Selling Price": 1600,
      "Stock Quantity": 10,
      "Expiry Date": utcDate(2028, b, 1),
    });
    rows.push({
      "Product Name": name,
      Category: "Antibiotics",
      "Cost Price": 1200,
      "Selling Price": 1600,
      "Stock Quantity": 6,
      "Expiry Date": utcDate(2029, b, 1),
    });
    if (b === 1) {
      rows.push({
        "Product Name": name,
        Category: "Antibiotics",
        "Cost Price": 1250,
        "Selling Price": 1600,
        "Stock Quantity": 4,
        "Expiry Date": utcDate(2030, 1, 1),
      });
    }
  }

  // 2 names repeated with different selling prices (4 rows)
  rows.push(
    { "Product Name": "Price Split Med A", Category: "Analgesics", "Cost Price": 400, "Selling Price": 600, "Stock Quantity": 5, "Expiry Date": utcDate(2028, 4, 1) },
    { "Product Name": "Price Split Med A", Category: "Analgesics", "Cost Price": 400, "Selling Price": 700, "Stock Quantity": 8, "Expiry Date": utcDate(2029, 4, 1) },
    { "Product Name": "Price Split Med B", Category: "Vitamins", "Cost Price": 800, "Selling Price": 1100, "Stock Quantity": 3, "Expiry Date": utcDate(2028, 6, 1) },
    { "Product Name": "Price Split Med B", Category: "Vitamins", "Cost Price": 800, "Selling Price": 1250, "Stock Quantity": 7, "Expiry Date": utcDate(2029, 6, 1) },
  );

  // 2 exact copies (of Invented Med 01 and Invented Med 02)
  rows.push({ ...rows[0] }, { ...rows[1] });

  // 1 same-batch-different-quantity pair
  rows.push(
    { "Product Name": "Summed Batch Med", Category: "Analgesics", "Cost Price": 300, "Selling Price": 450, "Stock Quantity": 4, "Expiry Date": utcDate(2028, 9, 1) },
    { "Product Name": "Summed Batch Med", Category: "Analgesics", "Cost Price": 300, "Selling Price": 450, "Stock Quantity": 6, "Expiry Date": utcDate(2028, 9, 1) },
  );

  // 2 unreadable expiries and 1 two-digit-year expiry
  rows.push(
    { "Product Name": "Bad Expiry Med 1", Category: "Vitamins", "Cost Price": 200, "Selling Price": 350, "Stock Quantity": 5, "Expiry Date": "13/2026" },
    { "Product Name": "Bad Expiry Med 2", Category: "Vitamins", "Cost Price": 200, "Selling Price": 350, "Stock Quantity": 5, "Expiry Date": "2O27" },
    { "Product Name": "Two Digit Year Med", Category: "Vitamins", "Cost Price": 200, "Selling Price": 350, "Stock Quantity": 5, "Expiry Date": "01/05/27" },
  );

  // 1 near-duplicate pair
  rows.push(
    { "Product Name": "FAIR & WHITE LOTION 250ML", Category: "Skincare", "Cost Price": 3000, "Selling Price": 4500, "Stock Quantity": 4, "Expiry Date": utcDate(2029, 2, 1) },
    { "Product Name": "Fair and White Lotion 250ml", Category: "Skincare", "Cost Price": 3000, "Selling Price": 4500, "Stock Quantity": 3, "Expiry Date": utcDate(2029, 5, 1) },
  );

  // 1 case/whitespace variant of another name
  rows.push(
    { "Product Name": "  invented   med  03 ", Category: "Analgesics", "Cost Price": 575, "Selling Price": 855, "Stock Quantity": 9, "Expiry Date": utcDate(2030, 3, 1), Size: "500mg" },
  );

  // 1 name blank-category on one row and categorised on another
  rows.push(
    { "Product Name": "Blank Cat Med", "Cost Price": 450, "Selling Price": 650, "Stock Quantity": 5, "Expiry Date": utcDate(2028, 7, 1) },
    { "Product Name": "Blank Cat Med", Category: "Antimalarials", "Cost Price": 450, "Selling Price": 650, "Stock Quantity": 7, "Expiry Date": utcDate(2029, 7, 1) },
  );

  // 1 same name with two different Size values
  rows.push(
    { "Product Name": "Dual Size Cream", Category: "Skincare", Size: "50g", "Cost Price": 900, "Selling Price": 1300, "Stock Quantity": 5 },
    { "Product Name": "Dual Size Cream", Category: "Skincare", Size: "100g", "Cost Price": 1500, "Selling Price": 2200, "Stock Quantity": 3 },
  );

  // 1 barcode conflict (same barcode as Barcode Alpha, name matches Barcode Beta)
  rows.push(
    { "Product Name": "Barcode Alpha", Category: "OTC", Barcode: "8901234567890", "Selling Price": 500, "Stock Quantity": 5 },
    { "Product Name": "Barcode Beta", Category: "OTC", "Selling Price": 600, "Stock Quantity": 2 },
    { "Product Name": "Barcode Beta", Category: "OTC", Barcode: "8901234567890", "Selling Price": 600, "Stock Quantity": 4 },
  );

  // 1 already-expired batch
  rows.push({
    "Product Name": "Expired Syrup",
    Category: "Analgesics",
    "Cost Price": 250,
    "Selling Price": 400,
    "Stock Quantity": 2,
    "Expiry Date": utcDate(2024, 1, 1),
  });

  // 2 fully blank rows
  rows.splice(10, 0, {});
  rows.splice(45, 0, {});

  return rows;
}

export const LEDGER_FIXTURE_ROWS: LedgerFixtureRow[] = buildRows();

export async function buildLedgerXlsx(): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Inventory");
  ws.addRow([...LEDGER_HEADERS]);
  for (const row of LEDGER_FIXTURE_ROWS) {
    ws.addRow(LEDGER_HEADERS.map((h) => row[h] ?? null));
  }
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

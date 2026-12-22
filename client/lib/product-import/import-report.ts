import { formatDateSafe } from "@/lib/utils/date-utils";
import type { ImportPlan, ImportRunResult } from "./types";

export const REPORT_HEADERS = [
  "Sheet row",
  "Product (file)",
  "Action",
  "Matched product",
  "Batch number",
  "Quantity",
  "Expiry (DD/MM/YYYY)",
  "Cost price",
  "Selling price applied",
  "Notes",
] as const;

export function planToReportRows(plan: ImportPlan): { headers: string[]; rows: Record<string, unknown>[] } {
  const rows: Record<string, unknown>[] = [];

  for (const line of plan.lines) {
    const baseNotes = [
      line.blocking ? `Blocked: ${line.blocking}` : null,
      ...line.notices,
      ...line.conflicts.map((c) => `${c.field} conflict (chosen: ${String(c.chosen ?? "")})`),
    ]
      .filter(Boolean)
      .join("; ");

    if (line.batches.length > 0) {
      for (const batch of line.batches) {
        rows.push({
          "Sheet row": batch.sheetRows.join(", "),
          "Product (file)": String(line.fields.name ?? ""),
          Action: line.included ? line.action : "excluded",
          "Matched product": line.matchedName ?? "",
          "Batch number": batch.batchNumber,
          Quantity: batch.quantity,
          "Expiry (DD/MM/YYYY)": formatDateSafe(batch.expiryDate, "dd/MM/yyyy", ""),
          "Cost price": batch.costPrice ?? "",
          "Selling price applied": line.fields.selling_price ?? "",
          Notes: baseNotes,
        });
      }
    } else {
      rows.push({
        "Sheet row": line.sheetRows.join(", "),
        "Product (file)": String(line.fields.name ?? ""),
        Action: line.included ? line.action : "excluded",
        "Matched product": line.matchedName ?? "",
        "Batch number": "",
        Quantity: line.recountTarget ?? "",
        "Expiry (DD/MM/YYYY)": "",
        "Cost price": "",
        "Selling price applied": line.fields.selling_price ?? "",
        Notes: baseNotes,
      });
    }
  }

  for (const s of plan.skipped) {
    rows.push({
      "Sheet row": s.sheetRow,
      "Product (file)": "",
      Action: "skipped",
      "Matched product": "",
      "Batch number": "",
      Quantity: "",
      "Expiry (DD/MM/YYYY)": "",
      "Cost price": "",
      "Selling price applied": "",
      Notes: s.reason,
    });
  }

  for (const issue of plan.cellIssues) {
    rows.push({
      "Sheet row": issue.sheetRow,
      "Product (file)": issue.productName ?? "",
      Action: "invalid_cell",
      "Matched product": "",
      "Batch number": "",
      Quantity: "",
      "Expiry (DD/MM/YYYY)": "",
      "Cost price": "",
      "Selling price applied": "",
      Notes: `${issue.field}: ${issue.message}`,
    });
  }

  return { headers: [...REPORT_HEADERS], rows };
}

export function resultToReportRows(
  plan: ImportPlan,
  result: ImportRunResult,
): { headers: string[]; rows: Record<string, unknown>[] } {
  const base = planToReportRows(plan);
  const recountByProduct = new Map(
    (result.recountOutcomes ?? []).map((r) => [r.productName.toLowerCase(), r]),
  );

  const rows = base.rows.map((row) => {
    const action = String(row.Action ?? "");
    let outcome = action;
    if (action === "create") outcome = "Created";
    else if (action === "update") {
      const rec = recountByProduct.get(String(row["Product (file)"] ?? "").toLowerCase());
      outcome = rec ? (rec.status === "done" ? "Updated & recounted" : `Updated (recount failed: ${rec.reason ?? "error"})`) : "Updated";
    } else if (action === "no_change") outcome = "Unchanged";
    else if (action === "skipped" || action === "excluded") outcome = "Skipped";
    else if (action === "invalid_cell") outcome = "Cell warning";
    return { ...row, Result: outcome };
  });

  return { headers: [...REPORT_HEADERS, "Result"], rows };
}

export function buildImportReportFilename(kind: "preview" | "report", now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const d = pad(now.getDate());
  const m = pad(now.getMonth() + 1);
  const y = now.getFullYear();
  const hh = pad(now.getHours());
  const mm = pad(now.getMinutes());
  return `import-${kind}-${d}-${m}-${y}_${hh}${mm}.csv`;
}

export function isSyncStale(lastSyncTime: string | null, nowMs: number = Date.now()): boolean {
  if (!lastSyncTime) return true;
  const parsed = Date.parse(lastSyncTime);
  if (!Number.isFinite(parsed)) return true;
  return nowMs - parsed > 15 * 60 * 1000;
}

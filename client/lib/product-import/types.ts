import type { ProductImportRow } from "@/lib/utils/product-import-export";

export type LineAction = "create" | "update" | "no_change" | "conflict";

export interface CellIssue {
  sheetRow: number;
  field: string;
  rawValue: string;
  message: string;
  productName?: string;
}

export interface PlanBatch {
  sheetRows: number[];
  quantity: number;
  expiryDate: string | null;
  costPrice: number | null;
  supplier: string | null;
  location?: string | null;
  batchNumber: string;
  merged: boolean;
}

export interface FieldConflict {
  field: "selling_price" | "reorder_level" | "max_stock_level" | "show_online" | "category" | "location" | "cost_price" | "supplier";
  choiceKey?: string;
  values: unknown[];
  chosen: unknown;
}

export interface PlanLineChange {
  field: string;
  from: unknown;
  to: unknown;
}

export interface PlanLine {
  key: string;
  action: LineAction;
  sheetRows: number[];
  matchedProductId: string | null;
  matchedName: string | null;
  fields: Record<string, unknown>;
  changes: PlanLineChange[];
  batches: PlanBatch[];
  recountTarget: number | null;
  currentStock: number | null;
  conflicts: FieldConflict[];
  blocking: string | null;
  notices: string[];
  suggestion: { id: string; name: string } | null;
  suggestionSourceKey?: string | null;
  included: boolean;
}

export interface SkippedRow {
  sheetRow: number;
  reason: "exact_copy" | "no_name" | "excluded";
}

export interface ImportPlan {
  lines: PlanLine[];
  skipped: SkippedRow[];
  cellIssues: CellIssue[];
  counts: {
    create: number;
    update: number;
    noChange: number;
    conflict: number;
    batches: number;
    skipped: number;
    invalidCells: number;
  };
}

export interface PlanOverrides {
  excludedRows: Set<number>;
  excludedLines: Set<string>;
  includedCopies: Set<number>;
  fieldChoices: Map<string, Map<string, unknown>>;
  useSuggestion: Set<string>;
}

export interface PlannedRowInput {
  sheetRow: number;
  row: ProductImportRow;
  issues?: CellIssue[];
}

export interface ProductIndexEntry {
  id: string;
  name: string;
  nameKey: string;
  categoryId: string | null;
  categoryName: string | null;
  categoryKey: string | null;
  strengthKey: string | null;
  barcode: string | null;
  nearKey: string;
  sellingPrice: number;
  reorderLevel: number;
  maxStockLevel?: number | null;
  showOnline: number;
  strength: string | null;
  location?: string | null;
  currentStock: number;
  activeBatchCount: number;
  activeBatchCostPrice: number | null;
  source: "existing" | "planned";
}

export interface BuildImportPlanOptions {
  updateStockForMatched?: boolean;
  hasLotColumn?: boolean;
  todayIso?: string;
}

export interface RecountOutcome {
  productId: string;
  productName: string;
  targetQty: number;
  status: "done" | "failed" | "skipped";
  reason?: string;
}

export interface ImportRunResult {
  created: number;
  updated: number;
  unchanged?: number;
  skipped: { row: number; reason: string }[];
  stockAdjusted: number;
  additionalBatches?: number;
  runId?: string;
  recountOutcomes?: RecountOutcome[];
}

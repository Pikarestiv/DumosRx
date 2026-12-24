export const CATALOG_FIELDS = ["brand", "generic_name", "strength", "dosage_form", "manufacturer", "category"] as const;
export type CatalogField = (typeof CATALOG_FIELDS)[number];

export type CatalogSource = "You" | "NAFDAC" | "Suggestions" | "Store";
export type CatalogMissing = "category" | "barcode" | "nafdac" | "details";
export type CatalogStatusFilter = "active" | "archived" | "all";

export type CatalogPageSize = 10 | 25 | 50;

export interface CatalogFilters {
  search: string;
  missing: CatalogMissing | "";
  status: CatalogStatusFilter;
  source: CatalogSource | "";
  page: number;
  perPage: CatalogPageSize;
}

export interface CatalogPriceStat {
  currency: string;
  min: string;
  avg: string;
  max: string;
  stores: number;
}

export interface CatalogFamilyRow {
  id: string;
  brand: string | null;
  generic_name: string | null;
  strength: string | null;
  dosage_form: string | null;
  manufacturer: string | null;
  category: string;
  variant_count: number;
  store_count: number;
  price: CatalogPriceStat[];
  status: "active" | "archived" | string;
  provenance: Record<CatalogField, CatalogSource | null>;
  needs_review: boolean;
}

export interface CatalogListResponse {
  data: CatalogFamilyRow[];
  current_page: number;
  last_page: number;
  total: number;
}

export interface CatalogMissingCounts {
  category: number;
  barcode: number;
  nafdac: number;
  details: number;
}

export interface CatalogFieldValue {
  value: string | null;
  source: CatalogSource;
  source_ref: string | null;
  stores: number;
}

export interface CatalogFieldState {
  state: string;
  value: string | null;
  source: CatalogSource | null;
  values: CatalogFieldValue[];
}

export interface CatalogVariant {
  id: string;
  pack_size: string | null;
  barcode: string | null;
  nafdac_number: string | null;
  greenbook_product_id: string | null;
  registration_number: string | null;
  status: string;
  archive_decision_id: string | null;
  merge_decision_id: string | null;
  store_count: number;
  price: CatalogPriceStat[];
  fields: Record<string, CatalogFieldState>;
}

export type CatalogMatchConfidence = "conflict" | "possible" | "none";

export interface CatalogObservationRow {
  observation_id: string;
  store_id: string;
  store_name: string | null;
  currency: string | null;
  selling_price: string | null;
  store_product_id: string;
  confidence: CatalogMatchConfidence;
  name: string | null;
  generic_name: string | null;
  strength: string | null;
  dosage_form: string | null;
  pack_size: string | null;
  barcode: string | null;
  nafdac_number: string | null;
  manufacturer: string | null;
  candidate_family_ids: string[];
  candidate_variant_ids: string[];
  differing_fields: string[];
  missing_fields: string[];
  derived_strength: string | null;
  derived_form: string | null;
}

export interface CatalogCandidate {
  variant_id: string;
  family_id: string;
  family_name: string | null;
  pack_size: string | null;
}

export interface CatalogMergedVariant {
  id: string;
  pack_size: string | null;
  merged_into_id: string;
  merge_decision_id: string | null;
}

export interface CatalogPossibleMatchRow extends CatalogObservationRow {
  candidates: CatalogCandidate[];
}

export interface CatalogStoreDifference extends CatalogObservationRow {
  variant_id: string | null;
  is_demo: boolean;
}

export interface CatalogFamilyDetail {
  id: string;
  status: string;
  merged_into_id: string | null;
  survivor_id: string | null;
  archive_decision_id: string | null;
  merge_decision_id: string | null;
  fields: Record<string, CatalogFieldState>;
  store_count: number;
  price: CatalogPriceStat[];
  variants: CatalogVariant[];
  merged_variants: CatalogMergedVariant[];
  store_differences: CatalogStoreDifference[];
  possible_matches: CatalogPossibleMatchRow[];
}

export interface CatalogPossibleMatchCounts {
  possible: number;
  conflict: number;
  unmatched: number;
}

export interface CatalogPossibleMatchesResponse {
  matches: {
    data: CatalogPossibleMatchRow[];
    current_page: number;
    last_page: number;
    total: number;
  };
  counts: CatalogPossibleMatchCounts;
}

export interface CatalogDecision {
  id: string;
  type: string;
  target: Record<string, unknown>;
  actor_id: string | null;
  reverted_at: string | null;
}

export type CatalogTarget = "families" | "variants";

export interface CatalogObservationRef {
  store_id: string;
  store_product_id: string;
}

export type CatalogDecisionInput =
  | { type: "same"; observation: CatalogObservationRef; variant_id: string }
  | {
      type: "different";
      a: { observation: CatalogObservationRef };
      b: { observation: CatalogObservationRef } | { variant_id: string };
    }
  | { type: "ignore"; observation: CatalogObservationRef };

export type CatalogBulkAction = "confirm" | "keep_separate" | "ignore";

export interface CatalogBulkInput {
  action: CatalogBulkAction;
  items: CatalogObservationRef[];
  variant_id?: string;
}

export type CatalogBulkSkipReason = "already_grouped" | "already_ignored" | "already_separate" | "not_possible" | "no_candidate" | "ambiguous_candidates";

export interface CatalogBulkResult {
  batch_id: string | null;
  applied: number;
  skipped: Array<CatalogObservationRef & { reason: CatalogBulkSkipReason }>;
}

export interface CatalogBatchRevertResult {
  batch_id: string;
  reverted: number;
  already_reverted: number;
}

export type CatalogRecentAction = "confirm" | "keep_separate" | "new_product" | "ignore" | "same" | "different" | "override" | "merge" | "archive";
export type CatalogRecentStatus = "active" | "reverted" | "partly_reverted";

export interface CatalogRecentDecision {
  key: string;
  kind: "batch" | "single";
  batch_id: string | null;
  decision_ids: string[];
  action: CatalogRecentAction;
  count: number;
  created_at: string;
  actor_name: string | null;
  status: CatalogRecentStatus;
  reverted_at: string | null;
  can_undo: boolean;
  summary: { items: Array<{ label: string }>; more: number };
}

export interface CatalogRecentDecisionsResponse {
  data: CatalogRecentDecision[];
  meta: { page: number; per_page: number; total: number; last_page: number };
}

export const CATALOG_RUN_ACTIONS = ["import_suggestions", "import_nafdac", "refresh", "reconcile", "rebuild"] as const;
export type CatalogRunAction = (typeof CATALOG_RUN_ACTIONS)[number];
export type CatalogRunStatus = "running" | "succeeded" | "failed" | "abandoned";
export type CatalogRunSummary = Record<string, number>;

export interface CatalogRun {
  id: string;
  action: CatalogRunAction;
  status: CatalogRunStatus;
  processed: number;
  total: number | null;
  error_code: string | null;
  started_at: string | null;
  finished_at: string | null;
  summary: CatalogRunSummary | null;
}

export type CatalogLastRun = Omit<CatalogRun, "id" | "action">;

export interface CatalogDataCounts {
  families: number;
  variants: number;
  observations: number;
  possible: number;
  conflict: number;
  unmatched: number;
}

export interface CatalogData {
  counts: CatalogDataCounts;
  last_runs: Record<CatalogRunAction, CatalogLastRun | null>;
  active_run: CatalogRun | null;
  refresh_enabled: boolean;
  imports_enabled: boolean;
}

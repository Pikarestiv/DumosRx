import { vi } from "vitest";
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import CatalogPage from "@/app/admin/products/page";
import { webApiClient } from "@/lib/api/client";
import { useAdminAuthStore } from "@/lib/store/use-admin-auth-store";
import type { CatalogRecentDecision, CatalogData, CatalogFieldValue, CatalogRun, CatalogSource, CatalogFamilyDetail, CatalogFamilyRow, CatalogPossibleMatchRow } from "@/lib/types/admin-catalog";

import { nav } from "./nav-mock";

export { nav };

export const field = (value: string | null, source: string | null, state = "resolved", values: unknown[] = []) => ({ state, value, source: source as CatalogSource | null, values: values as CatalogFieldValue[] });

export const detail = (over: Partial<CatalogFamilyDetail> = {}): CatalogFamilyDetail =>
  ({
    id: "fam-1",
    status: "active",
    merged_into_id: null,
    survivor_id: "fam-1",
    archive_decision_id: null,
    merge_decision_id: null,
    fields: {
      brand: field("Panadol", "NAFDAC"),
      generic_name: field("Paracetamol", "Store"),
      strength: field(null, null, "unresolved", [
        { value: "500mg", source: "Store", source_ref: "Store scan", stores: 3 },
        { value: "650mg", source: "Suggestions", source_ref: null, stores: 1 },
      ]),
      dosage_form: field("Tablet", "You"),
      manufacturer: field(null, null, "missing"),
      category: field("Analgesics", "NAFDAC"),
    },
    store_count: 4,
    price: [{ currency: "NGN", min: "800.00", avg: "950.00", max: "1100.00", stores: 3 }],
    variants: [
      { id: "var-1", pack_size: "20 tablets", barcode: "6001", nafdac_number: "A4-1", greenbook_product_id: null, registration_number: null, status: "active", archive_decision_id: null, merge_decision_id: null, store_count: 3, price: [], fields: {} },
      { id: "var-2", pack_size: "10 tablets", barcode: "6002", nafdac_number: null, greenbook_product_id: null, registration_number: null, status: "active", archive_decision_id: null, merge_decision_id: null, store_count: 1, price: [], fields: {} },
    ],
    merged_variants: [],
    store_differences: [
      {
        observation_id: "obs-9", store_id: "ab12cd34ef56", store_name: "Greenfield Pharmacy", currency: "NGN", selling_price: "950.00", store_product_id: "sp-9", confidence: "possible",
        name: "Panadol 500", generic_name: "Paracetamol", strength: "500mg", dosage_form: "Tablet", pack_size: "24 tablets",
        barcode: "6009", nafdac_number: null, manufacturer: "GSK", candidate_family_ids: ["fam-1"], candidate_variant_ids: ["var-1"],
        differing_fields: ["pack_size"], missing_fields: [], derived_strength: null, derived_form: null, variant_id: "var-1", is_demo: false,
      },
    ],
    possible_matches: [],
    ...over,
  }) as CatalogFamilyDetail;

export const row = (id: string, brand: string): CatalogFamilyRow => ({
  id, brand, generic_name: "Paracetamol", strength: "500mg", dosage_form: "Tablet", manufacturer: "Acme",
  category: "Analgesics", variant_count: 2, store_count: 4, price: [{ currency: "NGN", min: "800.00", avg: "950.00", max: "1100.00", stores: 3 }], status: "active",
  provenance: { brand: "NAFDAC", generic_name: null, strength: null, dosage_form: null, manufacturer: null, category: null },
  needs_review: false,
});

export const match = (over: Partial<CatalogPossibleMatchRow> = {}): CatalogPossibleMatchRow => ({
  observation_id: "obs-1", store_id: "ab12cd34ef56", store_name: "Greenfield Pharmacy", currency: "NGN", selling_price: "950.00", store_product_id: "sp-1", confidence: "conflict",
  name: "Panadol Extra", generic_name: "Paracetamol", strength: "500mg", dosage_form: "Tablet", pack_size: "24 tablets",
  barcode: "6009", nafdac_number: null, manufacturer: null, candidate_family_ids: ["fam-1"], candidate_variant_ids: ["var-1"],
  differing_fields: ["strength", "pack_size"], missing_fields: [], derived_strength: null, derived_form: null,
  candidates: [{ variant_id: "var-1", family_id: "fam-1", family_name: "Panadol", pack_size: "20 tablets" }], ...over,
});

export const catalogData = (over: Partial<CatalogData> = {}): CatalogData => ({
  counts: { families: 120, variants: 310, observations: 4500, possible: 12, conflict: 3, unmatched: 40 },
  last_runs: { import_suggestions: null, import_nafdac: null, refresh: null, reconcile: null, rebuild: null },
  active_run: null,
  refresh_enabled: true,
  imports_enabled: true,
  ...over,
});

export const catalogRun = (over: Partial<CatalogRun> = {}): CatalogRun => ({
  id: "0b6f3f0e-6f5b-4a39-9a2f-3f1d6a7c9e11",
  action: "import_nafdac",
  status: "running",
  processed: 0,
  total: 12000,
  error_code: null,
  started_at: "2026-12-24T10:00:00Z",
  finished_at: null,
  summary: null,
  ...over,
});

export const recentEntry = (over: Partial<CatalogRecentDecision> = {}): CatalogRecentDecision => ({
  key: "7c1f0a52-2f4b-4c9e-9a53-6d1b6f0c8a11",
  kind: "batch",
  batch_id: "7c1f0a52-2f4b-4c9e-9a53-6d1b6f0c8a11",
  decision_ids: ["d1", "d2"],
  action: "ignore",
  count: 2,
  created_at: "2026-12-24T09:05:00.000000Z",
  actor_name: "Ada Admin",
  status: "active",
  reverted_at: null,
  can_undo: true,
  summary: { items: [{ label: "coke plastic (Pikalocal Store)" }, { label: "fanta can (Pikalocal Store)" }], more: 0 },
  ...over,
});

export type ScriptStep = CatalogRun | { reject: unknown };

export const state = { data: catalogData(), script: [] as ScriptStep[],  matches: [] as unknown[], detail: null as unknown, list: [] as unknown[], failMerge: false, failPatch: false, failRevert: false, hold: false, held: [] as Array<(v: unknown) => void>, matchPages: 1, bulk: null as unknown, batch: null as unknown, recent: [] as CatalogRecentDecision[], recentLastPage: 1, recentFail: false };

export const request = vi.spyOn(webApiClient, "request");
export const mutations = () =>
  request.mock.calls.filter((c) => ((c[1] as { method?: string } | undefined)?.method ?? "GET") !== "GET");

export function wire() {
  request.mockImplementation((url: string, init?: { method?: string; body?: unknown }) => {
    const method = init?.method ?? "GET";
    if (url.includes("catalog/runs")) {
      const next = state.script.shift();
      if (!next) return Promise.reject({ response: { status: 500, data: { message: "unscripted" } } });
      return "reject" in next ? Promise.reject(next.reject) : Promise.resolve(next as never);
    }
    if (url.endsWith("catalog/data")) return Promise.resolve(state.data as never);
    if (url.endsWith("decisions/bulk") || url.includes("decisions/batches/")) {
      const outcome = url.endsWith("decisions/bulk") ? state.bulk : state.batch;
      const settle = () => (outcome && typeof outcome === "object" && "reject" in outcome ? Promise.reject((outcome as { reject: unknown }).reject) : Promise.resolve(outcome as never));
      return state.hold ? new Promise((resolve) => state.held.push(() => resolve(settle()))) : settle();
    }
    if (url.includes("decisions/recent")) {
      if (state.recentFail) return Promise.reject({ response: { status: 500, data: { message: "SQLSTATE[HY000] secret" } } });
      const requested = Number(new URL(url, "http://x").searchParams.get("page") ?? 1);
      const perPage = Number(new URL(url, "http://x").searchParams.get("per_page") ?? 25);
      return Promise.resolve({ data: state.recent, meta: { page: requested, per_page: perPage, total: state.recent.length, last_page: state.recentLastPage } } as never);
    }
    if (method !== "GET") {
      if (state.failPatch && init?.method === "PATCH") return Promise.reject({ response: { status: 422, data: { message: "SQLSTATE[23000] secret" } } });
      if (state.failMerge && url.includes("merge")) return Promise.reject({ response: { status: 422, data: { message: "SQLSTATE[23000] secret" } } });
      if (state.failRevert && method === "DELETE") return Promise.reject({ response: { status: 422, data: { message: "SQLSTATE[23000] secret" } } });
      if (state.hold) return new Promise((resolve) => state.held.push(() => resolve({ id: "dec-77", type: "x", target: "t", actor_id: "u1", reverted_at: null } as never)));
      return Promise.resolve({ id: "dec-77", type: "x", target: "t", actor_id: "u1", reverted_at: null } as never);
    }
    if (url.includes("possible-matches")) {
      const rows = state.matches as CatalogPossibleMatchRow[];
      const requested = Number(new URL(url, "http://x").searchParams.get("page") ?? 1);
      return Promise.resolve({ matches: { data: requested > Math.max(1, state.matchPages) ? [] : rows, current_page: requested, last_page: Math.max(1, state.matchPages), total: rows.length }, counts: { possible: 2, conflict: 1, unmatched: 3 } } as never);
    }
    if (url.includes("missing-counts")) return Promise.resolve({ category: 0, barcode: 0, nafdac: 0, details: 0 } as never);
    if (url.includes("families/")) return Promise.resolve(state.detail as never);
    const rows = state.list as CatalogFamilyRow[];
    return Promise.resolve({ data: rows, current_page: 1, last_page: 1, total: rows.length } as never);
  });
}

export const asRole = (role: string) =>
  useAdminAuthStore.setState({ user: { id: "u1", email: "a@b.c", first_name: "A", last_name: "B", role } });

export function renderUi(ui: React.ReactElement = <CatalogPage />) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

export const undoAction = () => {
  const options = vi.mocked(toast.success).mock.calls.at(-1)?.[1] as { action: { label: string; onClick: () => void } };
  return options.action;
};

export function resetCatalogMocks() {
  request.mockReset();
  vi.mocked(toast.success).mockReset();
  vi.mocked(toast.error).mockReset();
  Object.assign(state, { data: catalogData(), script: [], matches: [], list: [], failMerge: false, failPatch: false, failRevert: false, hold: false, held: [], matchPages: 1, bulk: null, batch: null, recent: [], recentLastPage: 1, recentFail: false });
  state.detail = detail();
  nav.url = "";
  asRole("super_admin");
  wire();
}

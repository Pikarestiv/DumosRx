import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { webApiClient } from "@/lib/api/client";
import { useScopedKey } from "@/lib/api/query-scope";
import { CATALOG_DEFAULT_PAGE_SIZE, catalogFiltersToParams } from "@/lib/catalog-filters";
import type {
  CatalogBatchRevertResult,
  CatalogBulkInput,
  CatalogBulkResult,
  CatalogData,
  CatalogDecision,
  CatalogDecisionInput,
  CatalogFamilyDetail,
  CatalogFilters,
  CatalogPageSize,
  CatalogListResponse,
  CatalogMissingCounts,
  CatalogPossibleMatchesResponse,
  CatalogRecentDecisionsResponse,
  CatalogRun,
  CatalogRunAction,
  CatalogTarget,
} from "@/lib/types/admin-catalog";

const CATALOG_BASE = "admin/catalog";
export const CATALOG_KEY = "admin-catalog";

export const catalogListPath = (filters: CatalogFilters) => {
  const query = catalogFiltersToParams(filters).toString();
  return query ? `${CATALOG_BASE}?${query}` : CATALOG_BASE;
};

const fetchDetail = (familyId: string) =>
  webApiClient.request<CatalogFamilyDetail>(`${CATALOG_BASE}/families/${encodeURIComponent(familyId)}`);

export const useAdminCatalogList = (filters: CatalogFilters) =>
  useQuery({
    queryKey: useScopedKey([CATALOG_KEY, "list", filters]),
    queryFn: () => webApiClient.request<CatalogListResponse>(catalogListPath(filters)),
    placeholderData: (previous) => previous,
  });

export const useAdminCatalogMissingCounts = () =>
  useQuery({
    queryKey: useScopedKey([CATALOG_KEY, "missing-counts"]),
    queryFn: () => webApiClient.request<CatalogMissingCounts>(`${CATALOG_BASE}/missing-counts`),
  });

export const useAdminCatalogDetail = (familyId: string | null) =>
  useQuery({
    queryKey: useScopedKey([CATALOG_KEY, "detail", familyId]),
    queryFn: () => fetchDetail(familyId ?? ""),
    enabled: Boolean(familyId),
  });

const possibleMatchesPath = (page: number, perPage: CatalogPageSize) => {
  const params = new URLSearchParams({ page: String(page) });
  if (perPage !== CATALOG_DEFAULT_PAGE_SIZE) params.set("per_page", String(perPage));
  return `${CATALOG_BASE}/possible-matches?${params}`;
};

export const useAdminCatalogPossibleMatches = (page = 1, perPage: CatalogPageSize = CATALOG_DEFAULT_PAGE_SIZE, enabled = true) =>
  useQuery({
    queryKey: useScopedKey([CATALOG_KEY, "possible-matches", page, perPage]),
    queryFn: () => webApiClient.request<CatalogPossibleMatchesResponse>(possibleMatchesPath(page, perPage)),
    enabled,
    placeholderData: (previous) => previous,
  });

export const useAdminCatalogRecentDecisions = (page = 1, perPage: CatalogPageSize = CATALOG_DEFAULT_PAGE_SIZE) =>
  useQuery({
    queryKey: useScopedKey([CATALOG_KEY, "recent-decisions", page, perPage]),
    queryFn: () => webApiClient.request<CatalogRecentDecisionsResponse>(`${CATALOG_BASE}/decisions/recent?${new URLSearchParams({ page: String(page), per_page: String(perPage) })}`),
    placeholderData: (previous) => previous,
  });

function useCatalogMutation<TVars, TData = CatalogDecision>(run: (vars: TVars) => Promise<TData>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: [CATALOG_KEY],
    mutationFn: run,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [CATALOG_KEY] }),
  });
}

export const useCatalogOverride = () =>
  useCatalogMutation(({ target, id, field, value }: { target: CatalogTarget; id: string; field: string; value: string }) =>
    webApiClient.request<CatalogDecision>(`${CATALOG_BASE}/${target}/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: { field, value },
    }),
  );

export const useCatalogArchive = () =>
  useCatalogMutation(({ target, id }: { target: CatalogTarget; id: string }) =>
    webApiClient.request<CatalogDecision>(`${CATALOG_BASE}/${target}/${encodeURIComponent(id)}/archive`, { method: "POST" }),
  );

export const useCatalogMerge = () =>
  useCatalogMutation(({ target, absorbedId, survivorId }: { target: CatalogTarget; absorbedId: string; survivorId: string }) =>
    webApiClient.request<CatalogDecision>(`${CATALOG_BASE}/${target}/merge`, {
      method: "POST",
      body: { absorbed_id: absorbedId, survivor_id: survivorId },
    }),
  );

export const useCatalogRecordDecision = () =>
  useCatalogMutation((input: CatalogDecisionInput) =>
    webApiClient.request<CatalogDecision>(`${CATALOG_BASE}/decisions`, { method: "POST", body: input }),
  );

export const useCatalogRevert = () =>
  useCatalogMutation((decisionId: string) =>
    webApiClient.request<CatalogDecision>(`${CATALOG_BASE}/decisions/${encodeURIComponent(decisionId)}`, { method: "DELETE" }),
  );

export const useCatalogBulkDecision = () =>
  useCatalogMutation((input: CatalogBulkInput) =>
    webApiClient.request<CatalogBulkResult>(`${CATALOG_BASE}/decisions/bulk`, { method: "POST", body: input }),
  );

export const useCatalogBatchRevert = () =>
  useCatalogMutation((batchId: string) =>
    webApiClient.request<CatalogBatchRevertResult>(`${CATALOG_BASE}/decisions/batches/${encodeURIComponent(batchId)}`, { method: "DELETE" }),
  );

export const CATALOG_DATA_POLL_MS = 3000;

export const useCatalogData = (polling = false) =>
  useQuery({
    queryKey: useScopedKey([CATALOG_KEY, "data"]),
    queryFn: () => webApiClient.request<CatalogData>(`${CATALOG_BASE}/data`),
    refetchInterval: polling ? CATALOG_DATA_POLL_MS : false,
  });

export const useStartCatalogRun = () =>
  useMutation({
    mutationFn: (action: CatalogRunAction) =>
      webApiClient.request<CatalogRun>(`${CATALOG_BASE}/runs`, { method: "POST", body: { action } }),
  });

export const useStepCatalogRun = () =>
  useMutation({
    mutationFn: (runId: string) =>
      webApiClient.request<CatalogRun>(`${CATALOG_BASE}/runs/${encodeURIComponent(runId)}/step`, { method: "POST" }),
  });

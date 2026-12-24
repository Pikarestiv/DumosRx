import { useMutation, useQueryClient, useQuery } from "@tanstack/react-query";
import { webApiClient } from "./client";
import { useScopedKey } from "./query-scope";
import type { AdminSyncHealth, AdminStoreSyncHealth } from "@/lib/types/admin";
import type {
  StoreStockDivergence,
  StoreQueueState,
  StoreTableAgreement,
  SyncCommandRow,
} from "@/lib/types/admin-platform";

/** Raw refusal reasons are the sync engine's own vocabulary. The gloss is for
 * the operator; the raw string stays on screen so a support conversation can
 * quote it. See web/AGENTS.md. */
const REASON_LABELS: Record<string, string> = {
  permission_denied: "Refused: the pushing session had no access to that store",
  forbidden: "Refused: not permitted for this session, will retry",
  unsupported_operation: "Refused: the server does not sync this table",
  quantity_received_exceeds_ordered: "Rejected: received more stock than the order allows",
  version_conflict: "Conflict: another device changed this record first",
  stale_timestamp: "Conflict: an older edit arrived after a newer one",
  server_error: "Server error while applying this change — see the server log",
};

export function syncReasonLabel(reason: string): string | null {
  return Object.hasOwn(REASON_LABELS, reason) ? REASON_LABELS[reason] : null;
}

export const useAdminSyncHealth = () =>
  useQuery({
    queryKey: useScopedKey(["admin-sync-health"]),
    queryFn: () => webApiClient.request<AdminSyncHealth>("admin/sync/health"),
    staleTime: 60 * 1000,
  });

export const useAdminStoreSyncHealth = (storeId?: string, page = 1) =>
  useQuery({
    queryKey: useScopedKey(["admin-store-sync-health", storeId, page]),
    queryFn: () =>
      webApiClient.request<AdminStoreSyncHealth>(
        `admin/sync/stores/${storeId}?page=${page}`,
      ),
    enabled: Boolean(storeId),
    staleTime: 60 * 1000,
  });

export const useStoreStockDivergence = (storeId: string, enabled = true) =>
  useQuery({
    queryKey: useScopedKey(["admin-store-stock-divergence", storeId]),
    queryFn: () =>
      webApiClient.request<StoreStockDivergence>(`admin/stores/${storeId}/stock-divergence`),
    enabled: enabled && Boolean(storeId),
    staleTime: 60 * 1000,
  });

export const useStoreTableAgreement = (storeId: string, enabled = true) =>
  useQuery({
    queryKey: useScopedKey(["admin-store-table-agreement", storeId]),
    queryFn: () =>
      webApiClient.request<StoreTableAgreement>(`admin/stores/${storeId}/table-agreement`),
    enabled: enabled && Boolean(storeId),
    staleTime: 60 * 1000,
  });

export const useStoreQueueState = (storeId: string, enabled = true) =>
  useQuery({
    queryKey: useScopedKey(["admin-store-queue-state", storeId]),
    queryFn: () => webApiClient.request<StoreQueueState>(`admin/stores/${storeId}/queue-state`),
    enabled: enabled && Boolean(storeId),
    staleTime: 60 * 1000,
  });

export const SYNC_COMMANDS_KEY = "admin-store-sync-commands";

export const useStoreSyncCommands = (storeId: string, enabled = true) =>
  useQuery({
    queryKey: useScopedKey([SYNC_COMMANDS_KEY, storeId]),
    queryFn: () =>
      webApiClient.request<{ commands: SyncCommandRow[] }>(`admin/stores/${storeId}/sync-commands`),
    enabled: enabled && Boolean(storeId),
    staleTime: 30 * 1000,
  });

export const useIssueSyncCommandMutation = (storeId: string) => {
  const queryClient = useQueryClient();
  const queryKey = useScopedKey([SYNC_COMMANDS_KEY, storeId]);

  return useMutation({
    mutationFn: (body: {
      device_id: string;
      action: string;
      table_name?: string | null;
      record_id?: string | null;
    }) =>
      webApiClient.request(`admin/stores/${storeId}/sync-commands`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });
};

export const useDeleteStockReportMutation = (storeId: string) => {
  const queryClient = useQueryClient();
  const queryKey = useScopedKey(["admin-store-stock-divergence", storeId]);

  return useMutation({
    mutationFn: (deviceId: string) =>
      webApiClient.request(
        `admin/stores/${storeId}/stock-divergence/${encodeURIComponent(deviceId)}`,
        { method: "DELETE" },
      ),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey });
      void queryClient.invalidateQueries({ queryKey: ["admin-store-detail", storeId] });
    },
  });
};

/** A nickname is rendered by every admin screen that names a device, not just
 * the divergence panel, so this invalidates all of them. */
export const useSetDeviceNicknameMutation = (storeId: string) => {
  const queryClient = useQueryClient();
  const queryKey = useScopedKey(["admin-store-stock-divergence", storeId]);

  return useMutation({
    mutationFn: ({ deviceId, nickname }: { deviceId: string; nickname: string }) =>
      webApiClient.request(
        `admin/stores/${storeId}/devices/${encodeURIComponent(deviceId)}/nickname`,
        { method: "PUT", body: JSON.stringify({ nickname }) },
      ),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey });
      void queryClient.invalidateQueries({ queryKey: ["admin-store-detail"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-stores"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-store-queue-state"] });
    },
  });
};

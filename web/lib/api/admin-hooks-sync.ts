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
import type { StoreSyncDevices } from "@/lib/types/admin-sync-devices";

export const SYNC_DEVICES_KEY = "admin-store-sync-devices";

export { syncReasonLabel } from "@/lib/admin/sync-reasons";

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

export const useStoreSyncDevices = (storeId: string) =>
  useQuery({
    queryKey: useScopedKey([SYNC_DEVICES_KEY, storeId]),
    queryFn: () => webApiClient.request<StoreSyncDevices>(`admin/stores/${storeId}/sync-devices`),
    enabled: Boolean(storeId),
    staleTime: 60 * 1000,
  });

export const useStoreSyncFailures = (storeId: string, reason: string | null, page = 1) =>
  useQuery({
    queryKey: useScopedKey(["admin-store-sync-health", storeId, page, reason]),
    queryFn: () =>
      webApiClient.request<AdminStoreSyncHealth>(
        `admin/sync/stores/${storeId}?page=${page}&reason=${encodeURIComponent(reason ?? "")}`,
      ),
    enabled: Boolean(storeId && reason),
    staleTime: 60 * 1000,
  });

export const useForgetSyncDeviceMutation = (storeId: string) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (deviceId: string) =>
      webApiClient.request(`admin/stores/${storeId}/sync-devices/${encodeURIComponent(deviceId)}`, {
        method: "DELETE",
      }),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: [SYNC_DEVICES_KEY, storeId] });
      void queryClient.invalidateQueries({ queryKey: ["admin-store-detail", storeId] });
      void queryClient.invalidateQueries({ queryKey: ["admin-stores"] });
    },
  });
};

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
      void queryClient.invalidateQueries({ queryKey: [SYNC_DEVICES_KEY, storeId] });
    },
  });
};

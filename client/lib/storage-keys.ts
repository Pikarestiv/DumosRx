import type { RecentUser } from "@/lib/types/user";

export const STORAGE_KEYS = {
  authToken: "auth_token",
  authTokenIssuedAt: "auth_token_issued_at",
  user: "dumos_user",
  recentUsers: "dumos_recent_users",
  activeStoreId: "dumos_active_store_id",
  lastSyncTime: "last_sync_time",
  suggestions: "dumos_suggestions",
  apiUrl: "dumos_api_url",
  posCart: "pos-cart-storage",
  orphanRequeueMarker: "dumos_orphan_requeue_v1",
  deviceId: "dumos_device_id",
  impersonatedUser: "dumos_impersonated_user",
  impersonatorReturnCode: "impersonator_handoff_return_code",
  tillInspection: "dumos_till_inspection",
  lastSyncOutcome: "dumos_last_sync_outcome",
  pendingCrashes: "dumosrx_pending_crashes",
  clearedLegacyV2: "dumosrx_cleared_legacy_v2",
  justRestored: "dumos_just_restored",
  restoreUndoOffered: "dumos_restore_undo_offered",
  lastAuditLogPrune: "dumos_last_audit_log_prune",
  lastSyncHealthCheck: "dumos_last_sync_health_check",
  syncHealthDeficitState: "dumos_sync_health_deficit_state",
  syncUniqueSkipCounts: "dumos_sync_unique_skip_counts",
  syncDeliveredAges: "dumos_sync_delivered_ages",
  syncReportsSent: "dumos_sync_reports_sent",
  loginLockout: "dumos_login_lockout",
  tourCompleted: "dumos_client_tour_completed",
  tourSnoozedUntil: "dumos_client_tour_snoozed_until",
  widgetPromptDismissed: "dumos_widget_prompt_dismissed",
  sidebarCollapsed: "sidebar_collapsed",
  sidebarPeekEnabled: "sidebar_peek_enabled",
  timeFormatPreference: "drx_time_format_preference",
  notificationChime: "drx_online_order_chime",
  receiptPaperSize: "receipt_paper_size",
  labelPrintLayout: "label_print_layout",
  cameraScannerAllowed: "camera_scanner_allowed",
  scanCameraDeviceId: "drx_scan_camera_device_id",
  scanModeSound: "drx_scan_mode_sound",
  recentDownloads: "drx_recent_downloads",
  exportColumns: "drx_export_columns",
  chunkReloadGuard: "chunk-error-reload-attempted",
  productImageConfig: "drx_product_image_config",
  productFormDetailsOpen: "drx_product_form_details_open",
  lastProductCategory: "drx_last_product_category",
  nafdacCatalogVersion: "drx_nafdac_catalog_version",
  dashboardTip: "drx_dashboard_tip",
  dashboardSetupHidden: "drx_dashboard_setup_hidden",
  dashboardBranchesToday: "drx_dashboard_branches_today",
} as const;

export type StorageKey = (typeof STORAGE_KEYS)[keyof typeof STORAGE_KEYS];

function read(key: StorageKey): string | null {
  if (typeof localStorage === "undefined") return null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: StorageKey, value: string): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(key, value);
  } catch (err) {
    console.error(`Failed to persist ${key}`, err);
  }
}

function remove(key: StorageKey): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.removeItem(key);
  } catch {
    /* storage unavailable */
  }
}

export function readJsonItem<T>(key: StorageKey, fallback: T): T {
  const raw = read(key);
  if (raw === null) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch (err) {
    console.error(`Failed to parse ${key} from storage`, err);
    return fallback;
  }
}

export function writeJsonItem(key: StorageKey, value: unknown): void {
  write(key, JSON.stringify(value));
}

/** The `dumos_user` snapshot. Deliberately loose: different call sites read
 * different fields off it, and it is written from more than one flow. */
export interface StoredUserSnapshot {
  id?: string;
  first_name?: string;
  last_name?: string;
  name?: string;
  username?: string;
  email?: string;
  role?: string;
  store_id?: string;
  [key: string]: unknown;
}

export function getAuthToken(): string | null {
  return read(STORAGE_KEYS.authToken);
}

export function setAuthToken(token: string): void {
  write(STORAGE_KEYS.authToken, token);
}

export function clearAuthToken(): void {
  remove(STORAGE_KEYS.authToken);
}

export function getAuthTokenIssuedAt(): string | null {
  return read(STORAGE_KEYS.authTokenIssuedAt);
}

export function setAuthTokenIssuedAt(issuedAtMs: number): void {
  write(STORAGE_KEYS.authTokenIssuedAt, String(issuedAtMs));
}

export function clearAuthTokenIssuedAt(): void {
  remove(STORAGE_KEYS.authTokenIssuedAt);
}

export function getStoredUser(): StoredUserSnapshot | null {
  return readJsonItem<StoredUserSnapshot | null>(STORAGE_KEYS.user, null);
}

export function setStoredUser(user: unknown): void {
  writeJsonItem(STORAGE_KEYS.user, user);
}

export function clearStoredUser(): void {
  remove(STORAGE_KEYS.user);
}

export function getRecentUsers(): RecentUser[] {
  return readJsonItem<RecentUser[]>(STORAGE_KEYS.recentUsers, []);
}

export function setRecentUsers(users: RecentUser[]): void {
  writeJsonItem(STORAGE_KEYS.recentUsers, users);
}

export function clearRecentUsers(): void {
  remove(STORAGE_KEYS.recentUsers);
}

// The store id the API client stamps on `X-Store-Id`.
// Rationale: docs/CLIENT_LIB_COMMENTS.md#storage-keys-ts-L145
export function getStoredActiveStoreId(): string | null {
  return read(STORAGE_KEYS.activeStoreId);
}

export function setStoredActiveStoreId(storeId: string): void {
  write(STORAGE_KEYS.activeStoreId, storeId);
}

export function getLastSyncTime(): string | null {
  const stored = read(STORAGE_KEYS.lastSyncTime);
  if (!stored || Number.isNaN(new Date(stored).getTime())) return null;
  return stored;
}

// Whether anything is stored under the last-sync key, readable or not.
// Rationale: docs/CLIENT_LIB_COMMENTS.md#storage-keys-ts-L165
export function hasStoredLastSyncTime(): boolean {
  return read(STORAGE_KEYS.lastSyncTime) !== null;
}

export function setLastSyncTime(isoTimestamp: string): void {
  write(STORAGE_KEYS.lastSyncTime, isoTimestamp);
}

export function clearLastSyncTime(): void {
  remove(STORAGE_KEYS.lastSyncTime);
}

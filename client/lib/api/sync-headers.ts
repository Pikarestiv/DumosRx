import { getDeviceId } from "@/lib/utils/device-id";
import { getDeviceLabel } from "@/lib/utils/device-label";
import { getStoredActiveStoreId, getStoredUser } from "@/lib/storage-keys";
import { APP_VERSION, BUILD_SHA } from "@/lib/constants";

export function syncHeaders(runStoreId?: string | null): Record<string, string> {
  const headers: Record<string, string> = {};
  if (typeof window === "undefined") {
    return headers;
  }

  const activeStoreId = runStoreId ?? getStoredActiveStoreId();
  if (activeStoreId) {
    headers["X-Store-Id"] = activeStoreId;
  }
  headers["X-Device-Id"] = getDeviceId();
  headers["X-Device-Label"] = getDeviceLabel();
  headers["X-App-Version"] = APP_VERSION;
  headers["X-Build-Sha"] = BUILD_SHA;

  const actingUserId = getStoredUser()?.id;
  if (actingUserId) {
    headers["X-Acting-User-Id"] = actingUserId;
  }

  return headers;
}

import { StorefrontApiClient } from "./client-storefront";
import { syncHeaders } from "./sync-headers";

export interface RemoteUnit {
  id: string;
  store_id: string | null;
  store_name: string | null;
  product_id: string;
  product_name: string | null;
  imei_1: string | null;
  imei_2: string | null;
  serial_number: string | null;
  registered_at: string | null;
  live: boolean;
}

export interface UnitConflict {
  id: string;
  type: "identity" | "sold_twice" | "reservation";
  kind: "imei" | "serial" | null;
  value: string | null;
  detected_at: string;
  sale_ids: string[];
  holder: RemoteUnit | null;
  conflicting: RemoteUnit | null;
}

// The device reads and decisions that only the cloud can make (device-tracking design 7.5, 7.6).
export class UnitsApiClient extends StorefrontApiClient {
  async getUnitConflicts() {
    return this.request<{ conflicts: UnitConflict[] }>("/app/inventory-units/conflicts", { headers: syncHeaders() });
  }

  async lookupUnitAtOtherBranches(value: string) {
    return this.request<{ units: RemoteUnit[] }>(`/app/inventory-units/lookup?value=${encodeURIComponent(value)}`, {
      headers: syncHeaders(),
      signal: AbortSignal.timeout(2000),
      suppressErrorReport: true,
    });
  }

  async resolveUnitConflictAsDistinct(id: string, note: string) {
    return this.request<{ conflict: unknown }>(`/app/inventory-units/conflicts/${encodeURIComponent(id)}/resolve`, {
      method: "POST",
      headers: syncHeaders(),
      body: JSON.stringify({ note }),
    });
  }

  async acknowledgeReservationConflict(id: string, note: string) {
    return this.request<{ conflict: unknown }>(`/app/inventory-units/conflicts/${encodeURIComponent(id)}/acknowledge`, {
      method: "POST",
      headers: syncHeaders(),
      body: JSON.stringify({ note }),
    });
  }

  async recordImeiException(id: string, reason: string) {
    return this.request<{ conflict: unknown }>(`/app/inventory-units/conflicts/${encodeURIComponent(id)}/override`, {
      method: "POST",
      headers: syncHeaders(),
      body: JSON.stringify({ reason }),
    });
  }
}

import { revokeThrowawayToken } from "@/lib/api/throwaway-token";
import { checkDeviceDataAgainstAccount } from "@/lib/device-data-owner";

export interface DeviceUpload {
  accountEmail: string;
  storeNames: string;
}

/** A cloud token held in memory only, until the device-data check passes or the user confirms. */
export interface PendingCloudLink {
  check: () => Promise<CloudLinkResult>;
  adopt: () => CloudLinkResult;
  discard: () => void;
}

export interface CloudLinkResult {
  success: boolean;
  message: string;
  storesToReplace?: string;
  upload?: DeviceUpload;
  canRetry?: boolean;
  pending?: PendingCloudLink;
}

export const failureMessage = (e: unknown) => (e instanceof Error ? e.message : "Failed to connect to cloud");

export function holdCloudToken(
  token: string,
  accountStoreId: string | null | undefined,
  accountEmail: string,
  adoptToken: () => CloudLinkResult,
): PendingCloudLink {
  let held = true;
  const pending: PendingCloudLink = {
    adopt: () => {
      held = false;
      return adoptToken();
    },
    discard: () => {
      if (!held) return;
      held = false;
      void revokeThrowawayToken(token, "cloud-link", "Unused cloud link sign-in was not signed out");
    },
    check: async () => {
      try {
        const verdict = await checkDeviceDataAgainstAccount(token, accountStoreId);
        if (verdict.kind === "fits") return pending.adopt();
        const storeNames = verdict.stores.map((store) => store.name).join(", ");
        return verdict.kind === "replace"
          ? { success: false, message: "This account doesn't own the store on this device.", storesToReplace: storeNames, pending }
          : { success: false, message: "This account already has its own stores.", upload: { accountEmail, storeNames }, pending };
      } catch (e) {
        return { success: false, message: failureMessage(e), canRetry: true, pending };
      }
    },
  };
  return pending;
}

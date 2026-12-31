import { revokeThrowawayToken } from "@/lib/api/throwaway-token";
import { checkDeviceDataAgainstAccount } from "@/lib/device-data-owner";

const OTHER_ACCOUNT_MESSAGE =
  "This account doesn't own the store on this device. To move the device to it, use Set up > Sign in, which checks for unsynced sales first.";
const UPLOAD_ELSEWHERE_MESSAGE =
  "This account already has its own stores, and this device's store hasn't been uploaded yet. To upload it to this account, sign in with a PIN on this device and link the account in Settings.";

const discard = (token: string) =>
  void revokeThrowawayToken(token, "email-sign-in", "Refused email sign-in was not signed out");

/** The "Someone else" cloud-password sign-in never asks to wipe or upload; it refuses and signs the unused token out. */
export async function refuseUnlessDeviceDataFits(token: string, accountStoreId?: string | null): Promise<void> {
  const verdict = await checkDeviceDataAgainstAccount(token, accountStoreId).catch((error: unknown) => {
    discard(token);
    throw error;
  });
  if (verdict.kind === "fits") return;
  discard(token);
  throw new Error(verdict.kind === "upload" ? UPLOAD_ELSEWHERE_MESSAGE : OTHER_ACCOUNT_MESSAGE);
}

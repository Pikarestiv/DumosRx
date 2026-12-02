import { useStore } from "@/lib/context/store-context";
import { expiryCountdown } from "@/lib/utils/expiry-countdown";
import { expiryWarningDays } from "@/lib/utils/expiry-warning-days";

export function useExpiryCountdown(expiryDate?: string) {
  const warningDays = expiryWarningDays(useStore().storeProfile);
  return expiryDate ? expiryCountdown(expiryDate, warningDays) : null;
}

import { useStore } from "@/lib/context/store-context";
import { expiryCountdown } from "@/lib/utils/expiry-countdown";

export function useExpiryCountdown(expiryDate?: string) {
  const warningDays = useStore().storeProfile?.expiry_warning_days || 90;
  return expiryDate ? expiryCountdown(expiryDate, warningDays) : null;
}

export const DEFAULT_EXPIRY_WARNING_DAYS = 90;

export function expiryWarningDays(
  storeProfile?: { expiry_warning_days?: number | null } | null,
): number {
  return storeProfile?.expiry_warning_days ?? DEFAULT_EXPIRY_WARNING_DAYS;
}

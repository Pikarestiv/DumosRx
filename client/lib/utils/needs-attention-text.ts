import { formatDateSafe, parseLocalDateOnly } from "@/lib/utils/date-utils";

export function expiringFirstLine(productName: string | null, nearestExpiry: string | null): string | null {
  if (!productName || !nearestExpiry) return null;
  const day = formatDateSafe(parseLocalDateOnly(nearestExpiry), "dd/MM/yyyy", "");
  return day ? `First: ${productName} on ${day}.` : null;
}

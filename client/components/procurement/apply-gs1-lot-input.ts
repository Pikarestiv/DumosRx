import { toast } from "sonner";
import { parseGs1Barcode } from "@/lib/utils/gs1-parser";
import type { ReceivedItemPayload } from "./receive-po-panel";

export function applyLotOrGs1Input(
  itemId: string,
  rawValue: string,
  onFieldChange: (
    itemId: string,
    field: keyof ReceivedItemPayload,
    value: string | number,
  ) => void,
): void {
  const parsed = parseGs1Barcode(rawValue);
  if (parsed && (parsed.batchNumber || parsed.expiryDate)) {
    onFieldChange(itemId, "lot_number", parsed.batchNumber ?? rawValue.trim());
    if (parsed.expiryDate) {
      onFieldChange(itemId, "expiry_date", parsed.expiryDate);
    }
    const parts = [
      parsed.batchNumber ? `batch ${parsed.batchNumber}` : null,
      parsed.expiryDate ? `expiry ${parsed.expiryDate}` : null,
    ].filter(Boolean);
    toast.info(`GS1 pack code parsed (${parts.join(", ")})`);
    return;
  }

  onFieldChange(itemId, "lot_number", rawValue);
}

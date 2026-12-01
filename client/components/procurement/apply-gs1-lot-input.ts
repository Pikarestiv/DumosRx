import type React from "react";
import { toast } from "sonner";
import { parseGs1Barcode } from "@/lib/utils/gs1-parser";
import type { ReceivedItemPayload } from "./receive-po-panel";

type FieldChange = (
  itemId: string,
  field: keyof ReceivedItemPayload,
  value: string | number,
) => void;

export function applyLotOrGs1Input(
  itemId: string,
  rawValue: string,
  onFieldChange: FieldChange,
): void {
  const parsed = parseGs1Barcode(rawValue);
  if (parsed && (parsed.batchNumber || parsed.expiryDate)) {
    onFieldChange(itemId, "lot_number", parsed.batchNumber ?? "");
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

export function gs1LotInputHandlers(itemId: string, onFieldChange: FieldChange) {
  return {
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      onFieldChange(itemId, "lot_number", e.target.value),
    onBlur: (e: React.FocusEvent<HTMLInputElement>) =>
      applyLotOrGs1Input(itemId, e.target.value, onFieldChange),
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      applyLotOrGs1Input(itemId, e.currentTarget.value, onFieldChange);
    },
  };
}

import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useStore } from "@/lib/context/store-context";
import { getCurrencySymbol } from "@/lib/utils";
import { FieldLabel } from "./field-label";
import type { Product } from "./types";

interface Props {
  formData: Product;
  onInputChange: (field: keyof Product, value: string | number | boolean | null) => void;
}

export function ProductStockFields({ formData, onInputChange }: Props) {
  const { storeType, storeProfile } = useStore();
  const currencySymbol = getCurrencySymbol(storeProfile?.currency);
  const tracksStock = formData.trackStock !== false;
  const showTrackStock = storeType !== "pharmacy" || !tracksStock;
  const lockedByStock = tracksStock && formData.stockQuantity > 0;

  const handleDefaultCostChange = (raw: string) => {
    const trimmed = raw.trim();
    if (trimmed === "") {
      onInputChange("defaultCostPrice", null);
      return;
    }
    const parsed = Number(trimmed);
    onInputChange("defaultCostPrice", Number.isFinite(parsed) && parsed >= 0 ? parsed : null);
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        {tracksStock ? (
          <FieldLabel
            htmlFor="reorderLevel"
            hint="You'll be alerted when stock falls to or below this number. Always entered in base units (see Packaging & Units below), not bulk units."
          >
            Reorder Level {formData.baseUnit ? `(in ${formData.baseUnit}s)` : "(in base units)"}
          </FieldLabel>
        ) : (
          <FieldLabel
            htmlFor="defaultCostPrice"
            hint="Optional estimated unit cost snapshotted onto sales when stock tracking is off, used to calculate gross profit. Leave blank if cost varies or profit is unknown. Avoid also recording the same direct material costs under Expenses, as this may double-count costs when calculating Net Profit."
          >
            Estimated Unit Cost ({currencySymbol}, Optional)
          </FieldLabel>
        )}
        {showTrackStock && (
          <div className="flex items-center gap-2">
            <FieldLabel
              htmlFor="trackStock"
              className="cursor-pointer whitespace-nowrap text-xs"
              hint="Disable stock tracking for physical products made to order or products that don't require quantity management. These products won't have stock quantities, inventory valuation or automatic profit calculations unless an estimated cost is set."
            >
              Track stock
            </FieldLabel>
            <Switch
              id="trackStock"
              checked={tracksStock}
              disabled={lockedByStock}
              onCheckedChange={(checked) => onInputChange("trackStock", checked)}
            />
          </div>
        )}
      </div>
      {tracksStock ? (
        <Input
          id="reorderLevel"
          type="number"
          inputMode="decimal"
          min="0"
          value={formData.reorderLevel || ""}
          onChange={(e) => onInputChange("reorderLevel", parseInt(e.target.value) || 0)}
          placeholder="e.g., 10"
        />
      ) : (
        <Input
          id="defaultCostPrice"
          type="number"
          inputMode="decimal"
          min="0"
          step="any"
          value={formData.defaultCostPrice ?? ""}
          onChange={(e) => handleDefaultCostChange(e.target.value)}
          placeholder="Leave blank if cost is unknown"
        />
      )}
      {showTrackStock && lockedByStock && (
        <p className="text-xs text-muted-foreground">Sell or adjust the remaining stock to zero first.</p>
      )}
    </div>
  );
}

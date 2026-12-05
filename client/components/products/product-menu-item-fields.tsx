import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { FieldLabel } from "./field-label";
import type { Product } from "./types";

const SIZE_GROUP_STORE_TYPES = new Set(["restaurant", "fashion", "beauty", "general"]);

interface Props {
  formData: Product;
  onInputChange: (field: keyof Product, value: string | number | boolean | null) => void;
  storeType: string | undefined;
}

export function MenuItemFields({ formData, onInputChange, storeType }: Props) {
  const showSizeGroup = SIZE_GROUP_STORE_TYPES.has(storeType ?? "");
  const tracksStock = formData.trackStock !== false;
  const showTrackStock = storeType === "restaurant" || !tracksStock;
  const lockedByStock = tracksStock && formData.stockQuantity > 0;

  return (
    <>
      {showSizeGroup && (
        <div className="space-y-2">
          <FieldLabel
            htmlFor="variantGroup"
            hint="Give each size of the same item the same group name, e.g. Margherita. The group takes one online listing slot."
          >
            Part of a size group
          </FieldLabel>
          <Input
            id="variantGroup"
            value={formData.variantGroup || ""}
            onChange={(e) => onInputChange("variantGroup", e.target.value)}
            placeholder="e.g., Margherita"
          />
        </div>
      )}

      {showTrackStock && (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <FieldLabel
              htmlFor="trackStock"
              className="cursor-pointer whitespace-nowrap"
              hint="Turn off for items made to order. Sales then skip stock counts, low-stock alerts and purchase orders."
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
          {lockedByStock && (
            <p className="text-xs text-muted-foreground">Sell or adjust the remaining stock to zero first.</p>
          )}
        </div>
      )}
    </>
  );
}

import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useStore } from "@/lib/context/store-context";
import { getCurrencySymbol } from "@/lib/utils";
import type { EditableAddonRow } from "./add-product-form-state";
import { FieldLabel } from "./field-label";
import { MenuItemAddonsEditor } from "./menu-item-addons-editor";
import type { Product } from "./types";

const SIZE_GROUP_STORE_TYPES = new Set(["restaurant", "fashion", "beauty", "general"]);

interface Props {
  formData: Product;
  onInputChange: (field: keyof Product, value: string | number | boolean | null) => void;
  storeType: string | undefined;
  addons?: EditableAddonRow[];
  onAddonsChange?: (next: EditableAddonRow[]) => void;
}

export function MenuItemFields({
  formData,
  onInputChange,
  storeType,
  addons = [],
  onAddonsChange,
}: Props) {
  const { storeProfile } = useStore();
  const currencySymbol = getCurrencySymbol(storeProfile?.currency);
  const showSizeGroup = SIZE_GROUP_STORE_TYPES.has(storeType ?? "");
  const tracksStock = formData.trackStock !== false;
  const showTrackStock = storeType !== "pharmacy" || !tracksStock;
  const lockedByStock = tracksStock && formData.stockQuantity > 0;
  const isAddon = formData.isAddon === true;
  const showAddonToggle = storeType === "restaurant" || isAddon;
  const isAddonLocked = addons.length > 0;
  const showAddonsEditor = storeType === "restaurant" && !isAddon && Boolean(onAddonsChange);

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
          {lockedByStock && (
            <p className="text-xs text-muted-foreground">Sell or adjust the remaining stock to zero first.</p>
          )}
        </div>
      )}

      {!tracksStock && (
        <div className="space-y-2 md:col-span-2">
          <FieldLabel
            htmlFor="defaultCostPrice"
            hint="Optional estimated unit cost snapshotted onto sales when stock tracking is off. Leave blank if cost varies or profit is unknown."
          >
            Estimated Unit Cost ({currencySymbol}, Optional)
          </FieldLabel>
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
          <p className="text-xs text-muted-foreground">
            Estimated unit cost is used to calculate gross profit. Avoid also recording the same direct material costs under Expenses, as this may double-count costs when calculating Net Profit.
          </p>
        </div>
      )}

      {showAddonToggle && (
        <div className="space-y-2 md:col-span-2">
          <div className="flex items-center gap-2">
            <FieldLabel
              htmlFor="isAddon"
              className="cursor-pointer whitespace-nowrap"
              hint="Hide from the main menu and offer only as an extra attached to other menu items."
            >
              Serve as add-on (not sold alone)
            </FieldLabel>
            <Switch
              id="isAddon"
              checked={isAddon}
              disabled={isAddonLocked}
              onCheckedChange={(checked) => onInputChange("isAddon", checked)}
            />
          </div>
          {isAddonLocked && (
            <p className="text-xs text-muted-foreground">
              Remove linked add-ons before marking this item as an add-on.
            </p>
          )}
        </div>
      )}

      {showAddonsEditor && onAddonsChange && (
        <MenuItemAddonsEditor
          currentProductId={formData.id || undefined}
          categoryName={formData.category}
          addons={addons}
          onChange={onAddonsChange}
        />
      )}
    </>
  );
}

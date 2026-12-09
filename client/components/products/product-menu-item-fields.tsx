import { Switch } from "@/components/ui/switch";
import { useStore } from "@/lib/context/store-context";
import type { EditableAddonRow } from "./add-product-form-state";
import { FieldLabel } from "./field-label";
import { MenuItemAddonsEditor } from "./menu-item-addons-editor";
import type { Product } from "./types";

interface Props {
  formData: Product;
  onInputChange: (field: keyof Product, value: string | number | boolean | null) => void;
  addons?: EditableAddonRow[];
  onAddonsChange?: (next: EditableAddonRow[]) => void;
}

export function MenuItemAddonFields({ formData, onInputChange, addons = [], onAddonsChange }: Props) {
  const { storeType } = useStore();
  const isAddon = formData.isAddon === true;
  const isAddonLocked = addons.length > 0;
  const showAddonsEditor = storeType === "restaurant" && !isAddon && Boolean(onAddonsChange);

  if (storeType !== "restaurant" && !isAddon) return null;

  return (
    <div className="space-y-4">
      <h3 className="font-serif font-bold text-lg border-b pb-2">Add-ons</h3>
      <div className="space-y-4 pl-[1px]">
        <div className="space-y-2">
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

        {showAddonsEditor && onAddonsChange && (
          <MenuItemAddonsEditor
            currentProductId={formData.id || undefined}
            categoryName={formData.category}
            addons={addons}
            onChange={onAddonsChange}
          />
        )}
      </div>
    </div>
  );
}

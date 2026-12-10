import { useStore } from "@/lib/context/store-context";
import type { EditableAddonRow } from "./add-product-form-state";
import { MenuItemAddonsEditor } from "./menu-item-addons-editor";
import type { Product } from "./types";

interface Props {
  formData: Product;
  addons?: EditableAddonRow[];
  onAddonsChange?: (next: EditableAddonRow[]) => void;
}

export function MenuItemAddonFields({ formData, addons = [], onAddonsChange }: Props) {
  const { storeType } = useStore();
  if (storeType !== "restaurant" || formData.isAddon || !onAddonsChange) return null;

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-serif text-xl font-semibold">Add-ons</h3>
        <span className="text-sm text-muted-foreground">Optional</span>
      </div>
      <p className="text-sm text-muted-foreground">
        Extras staff can add to this dish when taking an order. Leave a price blank to use the add-on&apos;s default.
      </p>
      <MenuItemAddonsEditor
        currentProductId={formData.id || undefined}
        categoryName={formData.category}
        addons={addons}
        onChange={onAddonsChange}
      />
    </section>
  );
}

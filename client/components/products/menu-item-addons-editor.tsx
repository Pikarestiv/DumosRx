import { useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useStore } from "@/lib/context/store-context";
import { getAvailableAddonProducts } from "@/lib/db/queries/product-addons";
import { queryKeys } from "@/lib/query-keys";
import { formatCurrency } from "@/lib/utils";
import type { EditableAddonRow } from "./add-product-form-state";
import { FieldLabel } from "./field-label";

interface MenuItemAddonsEditorProps {
  currentProductId?: string;
  addons: EditableAddonRow[];
  onChange: (next: EditableAddonRow[]) => void;
}

export function MenuItemAddonsEditor({
  currentProductId,
  addons,
  onChange,
}: MenuItemAddonsEditorProps) {
  const { storeProfile } = useStore();

  const { data: availableProducts = [] } = useQuery({
    ...queryKeys.products.availableAddons(currentProductId),
    queryFn: () => getAvailableAddonProducts(currentProductId),
  });

  const linkedIds = new Set(addons.map((row) => row.addon_product_id));
  const selectable = availableProducts.filter((item) => !linkedIds.has(item.id));

  const handleAdd = (addonId: string) => {
    const product = availableProducts.find((item) => item.id === addonId);
    if (!product || linkedIds.has(addonId)) return;
    onChange([
      ...addons,
      {
        addon_product_id: product.id,
        name: product.name,
        strength: product.strength || undefined,
        default_price: Number(product.selling_price) || 0,
        price_override: null,
      },
    ]);
  };

  const handlePriceOverrideChange = (index: number, rawValue: string) => {
    const trimmed = rawValue.trim();
    if (trimmed === "") {
      onChange(
        addons.map((row, idx) => (idx === index ? { ...row, price_override: null } : row)),
      );
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) return;
    onChange(
      addons.map((row, idx) => (idx === index ? { ...row, price_override: parsed } : row)),
    );
  };

  const handleMove = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= addons.length) return;
    const next = [...addons];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    onChange(next);
  };

  const handleRemove = (index: number) => {
    onChange(addons.filter((_, idx) => idx !== index));
  };

  return (
    <div className="md:col-span-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-3.5 space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <FieldLabel
          htmlFor="addonPicker"
          hint="Optional extras customers can pick with this menu item. Leave price override blank to use the add-on's default price."
        >
          Linked add-ons
        </FieldLabel>

        {selectable.length > 0 && (
          <Select value="" onValueChange={handleAdd}>
            <SelectTrigger
              id="addonPicker"
              aria-label="Add an add-on"
              className="h-9 sm:w-64 bg-white dark:bg-slate-900"
            >
              <SelectValue placeholder="Add an add-on..." />
            </SelectTrigger>
            <SelectContent>
              {selectable.map((item) => (
                <SelectItem key={item.id} value={item.id}>
                  {item.name}
                  {item.strength ? ` (${item.strength})` : ""} ·{" "}
                  {formatCurrency(Number(item.selling_price) || 0, storeProfile?.currency)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      {addons.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          {availableProducts.length === 0
            ? "No add-on items yet. Turn on 'Serve as add-on' on an item first to link it here."
            : "No add-ons linked yet."}
        </p>
      ) : (
        <div className="space-y-2">
          {addons.map((row, index) => (
            <div
              key={row.addon_product_id}
              className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2"
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium capitalize truncate">
                  {row.name}
                  {row.strength ? ` (${row.strength})` : ""}
                </p>
                <p className="text-xs text-muted-foreground">
                  Default: {formatCurrency(row.default_price, storeProfile?.currency)}
                </p>
              </div>

              <div className="flex items-center gap-1.5">
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  aria-label={`Price override for ${row.name}`}
                  placeholder="Default price"
                  value={row.price_override ?? ""}
                  onChange={(e) => handlePriceOverrideChange(index, e.target.value)}
                  className="h-8 w-32 text-xs"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8"
                  aria-label={`Move ${row.name} up`}
                  disabled={index === 0}
                  onClick={() => handleMove(index, -1)}
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8"
                  aria-label={`Move ${row.name} down`}
                  disabled={index === addons.length - 1}
                  onClick={() => handleMove(index, 1)}
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-destructive hover:text-destructive"
                  aria-label={`Remove ${row.name}`}
                  onClick={() => handleRemove(index)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

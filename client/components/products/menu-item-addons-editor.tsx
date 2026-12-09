import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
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
import {
  copyAddonsToCategory,
  getAddonParentTemplates,
  getAddonsForParent,
  getAvailableAddonProducts,
} from "@/lib/db/queries/product-addons";
import { getCategoryByName } from "@/lib/db/queries/products";
import { queryKeys } from "@/lib/query-keys";
import { formatCurrency } from "@/lib/utils";
import { toAddonInputs, type EditableAddonRow } from "./add-product-form-state";
import { FieldLabel } from "./field-label";

interface MenuItemAddonsEditorProps {
  currentProductId?: string;
  categoryName?: string;
  addons: EditableAddonRow[];
  onChange: (next: EditableAddonRow[]) => void;
}

export function MenuItemAddonsEditor({
  currentProductId,
  categoryName,
  addons,
  onChange,
}: MenuItemAddonsEditorProps) {
  const { storeProfile } = useStore();
  const [confirmApplyOpen, setConfirmApplyOpen] = useState(false);
  const [isApplyingSection, setIsApplyingSection] = useState(false);

  const { data: availableProducts = [] } = useQuery({
    ...queryKeys.products.availableAddons(currentProductId),
    queryFn: () => getAvailableAddonProducts(currentProductId),
  });

  const { data: templates = [] } = useQuery({
    ...queryKeys.products.addonTemplates(currentProductId),
    queryFn: () => getAddonParentTemplates(currentProductId),
  });

  const linkedIds = new Set(addons.map((row) => row.addon_product_id));
  const selectable = availableProducts.filter((item) => !linkedIds.has(item.id));
  const trimmedCategory = categoryName?.trim() ?? "";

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

  const handleCopyFromItem = async (sourceProductId: string) => {
    const sourceAddons = await getAddonsForParent(sourceProductId);
    if (sourceAddons.length === 0) return;
    onChange(
      sourceAddons.map((row) => ({
        addon_product_id: row.addon_product_id,
        name: row.addon_name,
        strength: row.addon_strength ?? undefined,
        default_price: Number(row.addon_selling_price) || 0,
        price_override: row.price_override != null ? Number(row.price_override) : null,
      })),
    );
    const sourceName = templates.find((item) => item.id === sourceProductId)?.name;
    toast.success(
      sourceName
        ? `Copied ${sourceAddons.length} add-on(s) from ${sourceName}.`
        : `Copied ${sourceAddons.length} add-on(s).`,
    );
  };

  const handleApplyToSection = async () => {
    if (!trimmedCategory) return;
    setIsApplyingSection(true);
    try {
      const categoryId = await getCategoryByName(trimmedCategory);
      if (!categoryId) {
        toast.info(`Save "${trimmedCategory}" first to apply add-ons to its items.`);
        setConfirmApplyOpen(false);
        return;
      }
      const updatedCount = await copyAddonsToCategory(currentProductId ?? "", categoryId, {
        sourceAddons: toAddonInputs(addons),
      });
      setConfirmApplyOpen(false);
      if (updatedCount === 0) {
        toast.info(`No other menu items in "${trimmedCategory}" to update.`);
      } else {
        toast.success(`Applied add-ons to ${updatedCount} item(s) in "${trimmedCategory}".`);
      }
    } catch (err) {
      console.error("Failed to apply add-ons to menu section:", err);
      toast.error("Failed to apply add-ons to menu section.");
    } finally {
      setIsApplyingSection(false);
    }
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

        <div className="flex flex-wrap items-center gap-2">
          {templates.length > 0 && (
            <Select value="" onValueChange={(val) => void handleCopyFromItem(val)}>
              <SelectTrigger
                aria-label="Copy add-ons from another item"
                className="h-9 sm:w-56 bg-white dark:bg-slate-900 text-xs"
              >
                <SelectValue placeholder="Copy add-ons from another item..." />
              </SelectTrigger>
              <SelectContent>
                {templates.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.name}
                    {item.strength ? ` (${item.strength})` : ""} ({item.addon_count})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          {selectable.length > 0 && (
            <Select value="" onValueChange={handleAdd}>
              <SelectTrigger
                id="addonPicker"
                aria-label="Add an add-on"
                className="h-9 sm:w-56 bg-white dark:bg-slate-900 text-xs"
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
      </div>

      {addons.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          {availableProducts.length === 0
            ? "No extras yet. Create an item with 'Serve as add-on' turned on, then link it here."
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

          {trimmedCategory && (
            <div className="flex justify-end pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setConfirmApplyOpen(true)}
              >
                Apply to menu section
              </Button>
            </div>
          )}
        </div>
      )}

      <AlertDialog open={confirmApplyOpen} onOpenChange={setConfirmApplyOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Apply add-ons to &ldquo;{trimmedCategory}&rdquo;?</AlertDialogTitle>
            <AlertDialogDescription>
              This replaces linked add-ons on all other non-add-on items in {trimmedCategory} with
              these {addons.length} add-on(s).
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isApplyingSection}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={isApplyingSection}
              onClick={(e) => {
                e.preventDefault();
                void handleApplyToSection();
              }}
            >
              Apply add-ons
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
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
import { ADDON_TABLE_GRID, MenuItemAddonRow } from "./menu-item-addon-row";
import { MenuItemAddonQuickCreate } from "./menu-item-addon-quick-create";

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
  const [isCreating, setIsCreating] = useState(false);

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
    <div className="flex flex-col gap-3">
      {addons.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
          <div
            className={`${ADDON_TABLE_GRID} hidden bg-slate-50 px-4 py-2 text-xs font-semibold text-muted-foreground sm:grid dark:bg-slate-800/40`}
          >
            <span>Add-on</span>
            <span>Price on this dish</span>
            <span className="sr-only">Actions</span>
          </div>
          <div className="-mt-px">
            {addons.map((row, index) => (
              <MenuItemAddonRow
                key={row.addon_product_id}
                row={row}
                currency={storeProfile?.currency}
                isFirst={index === 0}
                isLast={index === addons.length - 1}
                onPriceChange={(raw) => handlePriceOverrideChange(index, raw)}
                onMove={(delta) => handleMove(index, delta)}
                onRemove={() => handleRemove(index)}
              />
            ))}
          </div>
        </div>
      )}

      {addons.length === 0 && availableProducts.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No add-ons yet. Use Create a new add-on to make one and link it here.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Select value="" onValueChange={handleAdd} disabled={selectable.length === 0}>
          <SelectTrigger aria-label="Link an add-on" className="w-auto gap-1.5 bg-white font-medium dark:bg-slate-900">
            <Plus className="size-4" aria-hidden="true" />
            <SelectValue placeholder="Link an add-on" />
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

        {!isCreating && (
          <Button type="button" variant="ghost" className="font-medium text-primary" onClick={() => setIsCreating(true)}>
            Create a new add-on
          </Button>
        )}

        {templates.length > 0 && (
          <Select value="" onValueChange={(val) => void handleCopyFromItem(val)}>
            <SelectTrigger aria-label="Copy add-ons from another item" className="w-auto bg-white text-sm dark:bg-slate-900">
              <SelectValue placeholder="Copy from another item" />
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

        {addons.length > 0 && trimmedCategory && (
          <Button type="button" variant="ghost" className="font-medium" onClick={() => setConfirmApplyOpen(true)}>
            Apply to menu section
          </Button>
        )}
      </div>

      {isCreating && (
        <MenuItemAddonQuickCreate
          onCancel={() => setIsCreating(false)}
          onCreated={(row) => {
            onChange([...addons, row]);
            setIsCreating(false);
          }}
        />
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

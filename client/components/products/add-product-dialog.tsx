"use client";

import type React from "react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Loader2 } from "lucide-react";
import { useFeatureGate } from "@/lib/hooks/use-feature-gate";
import { DialogFooter } from "@/components/ui/dialog";
import { ResponsiveModal } from "@/components/ui/responsive-modal";

import { useStore } from "@/lib/context/store-context";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Product } from "./types";
import { ProductFormFields } from "./product-form-fields";
import {
  emptyProductForm,
  productFormFromEditing,
  applyProductFormChange,
  toAddonInputs,
  useProductAddonsState,
  useProductSuggestions,
} from "./add-product-form-state";
import type { NewProductPayload } from "@/lib/types/product";
import { capitalizeWords } from "@/lib/hooks/use-uppercase-display";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { useDuplicateProducts } from "@/lib/hooks/use-duplicate-products";
import { useOnlineListingCap } from "@/lib/hooks/use-online-listing-cap";
import { overCapMessage, refusesNewListing } from "@/lib/utils/storefront-entitlements";
import { toast } from "sonner";
import { useUnsavedWork } from "@/lib/hooks/use-unsaved-work";

interface AddProductDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** `onSaved` is invoked by the caller only once the save actually
   * succeeded, so the form is never cleared out from under a failed save. */
  onAddProduct: (
    product: NewProductPayload,
    keepOpen?: boolean,
    onSaved?: () => void,
  ) => void;
  editingProduct?: Product | null;
  initialData?: Partial<Product>;
  // Hide "Save & Add Another", for flows (e.g.
  // Rationale: docs/CLIENT_COMMENTS.md#block-components-products-add-product-dialog-tsx-L33
  hideAddAnother?: boolean;
  /** True while the caller's own create/update mutation is in flight, so the
   * buttons stay disabled for the whole round trip, not just re-entry. */
  isSubmitting?: boolean;
  initialFocusField?: "name" | "sellingPrice";
  notice?: string;
}

function readLastCategory(): string {
  try {
    return localStorage.getItem(STORAGE_KEYS.lastProductCategory) ?? "";
  } catch {
    return "";
  }
}

function rememberLastCategory(category: string) {
  try {
    if (category) localStorage.setItem(STORAGE_KEYS.lastProductCategory, category);
  } catch {}
}

export function AddProductDialog({
  open,
  onOpenChange,
  onAddProduct,
  editingProduct,
  initialData,
  hideAddAnother,
  isSubmitting = false,
  initialFocusField,
  notice,
}: AddProductDialogProps) {
  const { withRestriction } = useFeatureGate();
  const { t, storeType, storeProfile } = useStore();
  const [formData, setFormData] = useState<Product>(() =>
    editingProduct && open
      ? productFormFromEditing(editingProduct)
      : emptyProductForm(initialData, storeType),
  );
  const [alertMessage, setAlertMessage] = useState<string | null>(null);
  const [missingFieldsWarning, setMissingFieldsWarning] = useState<{
    keepOpen: boolean;
    fields: string[];
  } | null>(null);
  const [formSource, setFormSource] = useState({ open, editingProduct, initialData, storeType });
  const [addonSessionSeq, setAddonSessionSeq] = useState(0);
  const addonsState = useProductAddonsState(open, editingProduct?.id, storeType, addonSessionSeq);
  if (
    formSource.open !== open ||
    formSource.editingProduct !== editingProduct ||
    formSource.initialData !== initialData ||
    formSource.storeType !== storeType
  ) {
    setFormSource({ open, editingProduct, initialData, storeType });
    if (open) {
      setAddonSessionSeq((n) => n + 1);
      setFormData(
        editingProduct
          ? productFormFromEditing(editingProduct)
          : emptyProductForm(initialData, storeType),
      );
    }
  }

  useUnsavedWork(open);

  const listingCap = useOnlineListingCap();
  const normalizedVariantGroup = formData.variantGroup?.trim().toLowerCase() || "";
  const alreadyListed =
    Boolean(editingProduct?.showOnline) ||
    Boolean(formData.isAddon) ||
    Boolean(normalizedVariantGroup && listingCap.listedVariantGroups?.includes(normalizedVariantGroup));
  if (formData.showOnline && refusesNewListing(listingCap, { turningOn: true, alreadyListed })) {
    setFormData((prev) => ({ ...prev, showOnline: false }));
  }

  const isPharmacy = storeType === "pharmacy";
  const { sameBarcode } = useDuplicateProducts(formData);

  const suggestions = useProductSuggestions(
    isPharmacy,
    storeProfile?.show_retail_suggestions === 1,
  );

  const focusRequestedField = (fieldId: string) => {
    const el = document.getElementById(fieldId) as HTMLInputElement | null;
    if (!el) return false;
    el.focus();
    if (typeof el.select === "function") el.select();
    return true;
  };

  useEffect(() => {
    if (!open || !initialFocusField) return;
    const frame = requestAnimationFrame(() => {
      focusRequestedField(initialFocusField);
    });
    return () => cancelAnimationFrame(frame);
  }, [open, initialFocusField, editingProduct?.id]);

  const handleSubmit = (e?: React.FormEvent, keepOpen = false) => {
    if (e) e.preventDefault();
    if (isSubmitting) return;

    // Validation
    if (!formData.name) {
      setAlertMessage("Please enter a name");
      return;
    }

    if (sameBarcode) {
      setAlertMessage(`This barcode already belongs to "${sameBarcode.name}". Each barcode can only be on one ${t("product").toLowerCase()}.`);
      return;
    }

    const missingFields: string[] = [];
    if (!formData.sellingPrice) missingFields.push("Selling Price");
    if (formData.trackStock !== false && !formData.reorderLevel) missingFields.push("Reorder Level");
    if (missingFields.length > 0) {
      setMissingFieldsWarning({ keepOpen, fields: missingFields });
      return;
    }

    submitProduct(keepOpen);
  };

  const submitProduct = (keepOpen: boolean) => {
    const payload = {
      ...(editingProduct?.id
        ? { id: editingProduct.id }
        : storeType === "restaurant"
          ? { id: addonsState.draftProductId }
          : {}),
      name: formData.name,
      generic_name: formData.genericName,
      category_id: formData.category, // Storing as string name for now
      nafdac_number: formData.nafdacNumber,
      strength: formData.strength,
      dosage_form: formData.dosageForm,
      manufacturer: formData.manufacturer,
      location: formData.location?.trim() || null,
      selling_price: formData.sellingPrice,
      default_cost_price: formData.defaultCostPrice ?? null,
      reorder_level: formData.reorderLevel,
      barcode: formData.barcode,
      base_unit: formData.baseUnit,
      bulk_unit: formData.bulkUnit,
      units_per_bulk: formData.unitsPerBulk,
      show_online: formData.showOnline ? 1 : 0,
      requires_prescription: formData.requiresPrescription ? 1 : 0,
      is_controlled: formData.isControlled ? 1 : 0,
      track_stock: formData.trackStock === false ? 0 : null,
      variant_group: formData.variantGroup || null,
      is_addon: formData.isAddon ? 1 : null,
      ...(storeType === "restaurant" && addonsState.isReady
        ? { addons: formData.isAddon ? [] : toAddonInputs(addonsState.addons) }
        : {}),
    };

    // Only clear the form once the caller reports the save succeeded — otherwise a failed save would wipe everything the user…
    // Rationale: docs/CLIENT_COMMENTS.md#line-components-products-add-product-dialog-tsx-L246
    onAddProduct(payload, keepOpen, () => {
      if (!editingProduct) {
        rememberLastCategory(formData.category);
        addonsState.resetForNextCreate();
      }
      setFormData(emptyProductForm({ category: keepOpen ? formData.category : "" }, storeType));
    });
  };

  const handleInputChange = (field: keyof Product, value: string | number | boolean | null) => {
    if (field === "showOnline" && refusesNewListing(listingCap, { turningOn: value === true, alreadyListed })) {
      toast.error(overCapMessage(listingCap.cap ?? 0, listingCap.tier));
      return;
    }
    setFormData((prev) => applyProductFormChange(prev, field, value));
  };

  return (
    <>
      <ResponsiveModal
        swipeToDismiss={false}
        dismissOnOutsideClick={false}
        open={open}
        onOpenChange={onOpenChange}
        onOpenAutoFocus={
          initialFocusField
            ? (e) => {
                e.preventDefault();
                focusRequestedField(initialFocusField);
              }
            : undefined
        }
        title={
          <span className="font-serif font-bold text-2xl [[data-keyboard-open]_&]:text-lg">
            {editingProduct
              ? `Edit ${t("product")}`
              : `Add New ${t("product")}`}
          </span>
        }
        description={
          editingProduct
            ? `Update the details for ${
                storeProfile?.uppercase_display_enabled !== 0
                  ? editingProduct.name.toUpperCase()
                  : capitalizeWords(editingProduct.name)
              }. All fields marked with * are required.`
            : `Enter the details for the new ${t("product").toLowerCase()}. All fields marked with * are required.`
        }
        className="sm:max-w-3xl h-[95vh] sm:h-auto sm:max-h-[90vh] flex flex-col overflow-hidden px-0 sm:px-6 pb-0 sm:pb-6"
        headerClassName="px-4 pt-4 sm:p-0"
        footer={
          <DialogFooter className="bg-background border-t gap-2 p-4 [[data-keyboard-open]_&]:py-2 sm:p-0 sm:pt-4 flex-shrink-0">
            <Button
              type="button"
              variant="outline"
              className="w-full sm:w-auto [[data-keyboard-open]_&]:hidden sm:[[data-keyboard-open]_&]:inline-flex"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
              {!hideAddAnother && (
                <Button
                  type="button"
                  variant="outline"
                  className="border-accent text-accent hover:bg-accent/10 hover:text-primary w-full sm:w-auto [[data-keyboard-open]_&]:hidden sm:[[data-keyboard-open]_&]:inline-flex"
                  onClick={withRestriction((e: React.MouseEvent) => handleSubmit(e, true))}
                  disabled={isSubmitting}
                >
                  {editingProduct
                    ? `Update & Add Another`
                    : `Save & Add Another`}
                </Button>
              )}
              <Button
                type="submit"
                form="add-product-form"
                className="bg-accent hover:bg-accent/90 w-full sm:w-auto"
                disabled={isSubmitting}
              >
                {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {editingProduct
                  ? `Update ${t("product")}`
                  : `Add ${t("product")}`}
              </Button>
            </div>
          </DialogFooter>
        }
      >
        <form
          id="add-product-form"
          onSubmit={withRestriction(handleSubmit)}
          className="flex flex-col flex-1 min-h-0 overflow-hidden"
        >
          <div className="flex-1 overflow-y-auto stable-scrollbar px-4 sm:px-0 py-2">
            {notice && (
              <p role="note" className="mb-3 rounded-xl border border-amber-300 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                {notice}
              </p>
            )}
            <ProductFormFields
              formData={formData}
              onInputChange={handleInputChange}
              isPharmacy={isPharmacy}
              lastUsedCategory={editingProduct ? undefined : readLastCategory()}
              suggestions={suggestions}
              t={t}
              addons={addonsState.addons}
              onAddonsChange={addonsState.setAddons}
            />
          </div>
        </form>
      </ResponsiveModal>
      <ConfirmDialog
        open={!!alertMessage}
        onOpenChange={(open) => {
          if (!open) setAlertMessage(null);
        }}
        title="Validation Error"
        description={alertMessage || ""}
        confirmLabel="OK"
        hideCancel
        onConfirm={() => setAlertMessage(null)}
      />
      <ConfirmDialog
        open={!!missingFieldsWarning}
        onOpenChange={(open) => {
          if (!open) setMissingFieldsWarning(null);
        }}
        title="Missing details"
        description={`${missingFieldsWarning?.fields.join(" and ")} ${missingFieldsWarning && missingFieldsWarning.fields.length > 1 ? "are" : "is"} not set. You can add ${missingFieldsWarning && missingFieldsWarning.fields.length > 1 ? "these" : "this"} later, but stock alerts and sales may not work as expected until you do. Continue anyway?`}
        confirmLabel="Continue Anyway"
        variant="default"
        autoFocusConfirm
        onConfirm={() => {
          if (missingFieldsWarning) submitProduct(missingFieldsWarning.keepOpen);
        }}
      />
    </>
  );
}

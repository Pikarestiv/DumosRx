"use client";

import type React from "react";
import { useEffect, useState } from "react";
import { useFeatureGate } from "@/lib/hooks/use-feature-gate";
import { ResponsiveModal, ResponsiveModalBody } from "@/components/ui/responsive-modal";

import { useStore } from "@/lib/context/store-context";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Product } from "./types";
import { ProductFormFields } from "./product-form-fields";
import { AddProductDialogFooter } from "./add-product-dialog-footer";
import {
  emptyProductForm,
  productFormFromEditing,
  applyProductFormChange,
  buildProductPayload,
  maxStockLevelError,
  toAddonInputs,
  useProductAddonsState,
  useProductSuggestions,
} from "./add-product-form-state";
import type { NewProductPayload } from "@/lib/types/product";
import { capitalizeWords } from "@/lib/hooks/use-uppercase-display";
import { getAuthToken, STORAGE_KEYS } from "@/lib/storage-keys";
import { isImpersonatedSession } from "@/lib/utils/impersonation";
import { useDuplicateProducts } from "@/lib/hooks/use-duplicate-products";
import { useOnlineListingCap } from "@/lib/hooks/use-online-listing-cap";
import { overCapMessage, refusesNewListing } from "@/lib/utils/storefront-entitlements";
import { apiClient } from "@/lib/api/client";
import { normalizeNrn } from "@/lib/db/queries/nafdac-catalog";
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

const BUTTON_LIKE_INPUT_TYPES = new Set(["button", "submit", "reset", "image", "file", "color"]);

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

    const maxError = maxStockLevelError(formData);
    if (maxError) {
      setAlertMessage(maxError);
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
    const payload = buildProductPayload(formData, {
      id: editingProduct?.id || (storeType === "restaurant" ? addonsState.draftProductId : undefined),
      addons:
        storeType === "restaurant" && addonsState.isReady
          ? formData.isAddon ? [] : toAddonInputs(addonsState.addons)
          : undefined,
    });

    const savedSnapshot = {
      barcode: formData.barcode.trim(),
      nafdacNumber: formData.nafdacNumber,
      greenbookProductId: formData.greenbookProductId ?? undefined,
      productName: formData.name.trim() || undefined,
      category: formData.category,
    };

    onAddProduct(payload, keepOpen, () => {
      const normalizedNrn = normalizeNrn(savedSnapshot.nafdacNumber);
      const canLinkBarcode =
        isPharmacy &&
        !isImpersonatedSession() &&
        Boolean(getAuthToken()) &&
        (typeof navigator === "undefined" || navigator.onLine !== false) &&
        savedSnapshot.barcode.length >= 6 &&
        normalizedNrn.length >= 4 &&
        /\d/.test(normalizedNrn);

      if (canLinkBarcode) {
        void apiClient
          .linkNafdacBarcode({
            barcode: savedSnapshot.barcode,
            nafdacNumber: savedSnapshot.nafdacNumber,
            greenbookProductId: savedSnapshot.greenbookProductId,
            productName: savedSnapshot.productName,
          })
          .catch(() => {});
      }
      if (!editingProduct) {
        rememberLastCategory(savedSnapshot.category);
        addonsState.resetForNextCreate();
      }
      setFormData(emptyProductForm({ category: keepOpen ? savedSnapshot.category : "" }, storeType));
    });
  };

  const handleShortcut = (e: React.KeyboardEvent) => {
    if (e.key !== "Enter") return;
    if (!(e.metaKey || e.ctrlKey)) {
      if (e.target instanceof HTMLInputElement && !BUTTON_LIKE_INPUT_TYPES.has(e.target.type)) e.preventDefault();
      return;
    }
    e.preventDefault();
    withRestriction(handleSubmit)(undefined, e.shiftKey && !hideAddAnother);
  };

  const noun = formData.isAddon ? "add-on" : t("product").toLowerCase();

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
          <span className="font-serif text-2xl font-semibold [[data-keyboard-open]_&]:text-lg">
            {editingProduct ? `Edit ${noun}` : `New ${noun}`}
          </span>
        }
        description={
          editingProduct
            ? `Update the details for ${
                storeProfile?.uppercase_display_enabled !== 0
                  ? editingProduct.name.toUpperCase()
                  : capitalizeWords(editingProduct.name)
              }.`
            : "Only the name is required. You can fill in the rest later."
        }
        className="sm:max-w-3xl h-[95dvh] sm:h-auto sm:max-h-[90vh] flex flex-col overflow-hidden px-0 sm:px-6 pb-0 sm:pb-6"
        headerClassName="px-4 pt-4 sm:p-0"
        footer={
          <AddProductDialogFooter
            isEditing={Boolean(editingProduct)}
            noun={noun}
            hideAddAnother={hideAddAnother}
            isSubmitting={isSubmitting}
            onCancel={() => onOpenChange(false)}
            onAddAnother={withRestriction((e: React.MouseEvent) => handleSubmit(e, true))}
          />
        }
      >
        <form
          id="add-product-form"
          onSubmit={withRestriction(handleSubmit)}
          onKeyDown={handleShortcut}
          className="flex flex-col flex-1 min-h-0 overflow-hidden"
        >
          <ResponsiveModalBody className="px-4 mx-0 sm:px-1 sm:-mx-1 py-2 my-0">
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
              onOpenExisting={() => onOpenChange(false)}
            />
          </ResponsiveModalBody>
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

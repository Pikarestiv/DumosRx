import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FORM_SUGGESTIONS } from "@/lib/constants/suggestions";
import { getAddonsForParent, type ProductAddonInput } from "@/lib/db/queries/product-addons";
import { getSupplierNames } from "@/lib/db/queries/products";
import { queryKeys } from "@/lib/query-keys";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import type { NewProductPayload } from "@/lib/types/product";
import type { Product } from "./types";
import type { ProductSuggestions } from "./product-form-fields";

export interface EditableAddonRow {
  addon_product_id: string;
  name: string;
  strength?: string;
  default_price: number;
  price_override: number | null;
}

export function toAddonInputs(rows: EditableAddonRow[]): ProductAddonInput[] {
  return rows.map((row, index) => ({
    addon_product_id: row.addon_product_id,
    price_override: row.price_override,
    sort_order: index,
  }));
}

export function useProductAddonsState(
  open: boolean,
  editingProductId: string | undefined,
  storeType: string | undefined,
  sessionSeq = 0,
) {
  const [draftProductId, setDraftProductId] = useState(() => crypto.randomUUID());
  const sourceKey = `${open}:${editingProductId ?? "new"}:${sessionSeq}`;
  const [edits, setEdits] = useState<{ key: string; rows: EditableAddonRow[] } | null>(null);

  const addonsQuery = useQuery({
    ...queryKeys.products.addons(editingProductId),
    queryFn: () => getAddonsForParent(editingProductId ?? ""),
    enabled: open && Boolean(editingProductId) && storeType === "restaurant",
  });

  const isDirty = open && edits?.key === sourceKey;
  const loadedRows: EditableAddonRow[] = (addonsQuery.data ?? []).map((row) => ({
    addon_product_id: row.addon_product_id,
    name: row.addon_name,
    strength: row.addon_strength ?? undefined,
    default_price: Number(row.addon_selling_price) || 0,
    price_override: row.price_override != null ? Number(row.price_override) : null,
  }));

  const addons = isDirty ? edits.rows : loadedRows;
  const isReady = !editingProductId || addonsQuery.isFetched || isDirty;

  return {
    draftProductId,
    addons,
    isDirty,
    isReady,
    setAddons: (rows: EditableAddonRow[]) => setEdits({ key: sourceKey, rows }),
    resetForNextCreate: () => {
      setEdits(null);
      setDraftProductId(crypto.randomUUID());
    },
  };
}

export function emptyProductForm(initialData?: Partial<Product>, storeType?: string): Product {
  const defaultTrackStock =
    initialData?.trackStock !== undefined
      ? initialData.trackStock
      : storeType !== "restaurant";
  return {
    id: "",
    name: initialData?.name || "",
    genericName: initialData?.genericName || "",
    category: initialData?.category || "",
    nafdacNumber: "",
    strength: initialData?.strength || "",
    location: initialData?.location || "",
    dosageForm: initialData?.dosageForm || "",
    manufacturer: initialData?.manufacturer || "",
    sellingPrice: 0,
    reorderLevel: 0,
    maxStockLevel: null,
    barcode: "",
    baseUnit: "Unit",
    bulkUnit: "",
    unitsPerBulk: 1,
    status: "active",
    showOnline: true,
    requiresPrescription: false,
    isControlled: false,
    trackStock: defaultTrackStock,
    unitTracking: initialData?.unitTracking ?? null,
    defaultCostPrice: initialData?.defaultCostPrice ?? null,
    variantGroup: initialData?.variantGroup || "",
    isAddon: initialData?.isAddon ?? false,
    greenbookProductId: initialData?.greenbookProductId ?? null,
    costPrice: 0,
    stockQuantity: 0,
    batchNumber: "",
    expiryDate: "",
  };
}

export function applyProductFormChange(
  prev: Product,
  field: keyof Product,
  value: string | number | boolean | null,
): Product {
  const next = { ...prev, [field]: value };
  if (field === "isControlled" && value === true) next.showOnline = false;
  if (field === "nafdacNumber") next.greenbookProductId = null;
  return next;
}

export function buildProductPayload(
  formData: Product,
  extras: { id?: string; addons?: ProductAddonInput[] } = {},
): NewProductPayload {
  return {
    ...(extras.id ? { id: extras.id } : {}),
    name: formData.name,
    generic_name: formData.genericName,
    category_id: formData.category,
    nafdac_number: formData.nafdacNumber,
    strength: formData.strength,
    dosage_form: formData.dosageForm,
    manufacturer: formData.manufacturer,
    location: formData.location?.trim() || null,
    selling_price: formData.sellingPrice,
    default_cost_price: formData.defaultCostPrice ?? null,
    reorder_level: formData.reorderLevel,
    max_stock_level: formData.maxStockLevel ?? null,
    barcode: formData.barcode,
    base_unit: formData.baseUnit,
    bulk_unit: formData.bulkUnit,
    units_per_bulk: formData.unitsPerBulk,
    show_online: formData.showOnline ? 1 : 0,
    requires_prescription: formData.requiresPrescription ? 1 : 0,
    is_controlled: formData.isControlled ? 1 : 0,
    track_stock: formData.trackStock === false ? 0 : null,
    unit_tracking: formData.trackStock === false ? null : formData.unitTracking ?? null,
    variant_group: formData.variantGroup || null,
    is_addon: formData.isAddon ? 1 : null,
    ...(extras.addons ? { addons: extras.addons } : {}),
  };
}

export function maxStockLevelError(formData: Product): string | null {
  const max = formData.maxStockLevel;
  if (formData.trackStock === false || max == null) return null;
  if (!Number.isInteger(max) || max < 0) return "Maximum stock must be a whole number.";
  const reorder = formData.reorderLevel || 0;
  return max < reorder ? `Maximum stock must be at least the restock point (${reorder}).` : null;
}

export function profitPerSale(
  price: number,
  cost: number | null | undefined,
): { profit: number; marginPct: number } | null {
  if (cost == null || !Number.isFinite(cost) || !Number.isFinite(price) || price <= 0) return null;
  const profit = price - cost;
  return { profit, marginPct: Math.round((profit / price) * 100) };
}

export function unitPlural(unit: string): string {
  const word = unit.trim().toLowerCase() || "unit";
  if (word.endsWith("s")) return word;
  if (/(x|z|ch|sh)$/.test(word)) return `${word}es`;
  if (/[^aeiou]y$/.test(word)) return `${word.slice(0, -1)}ies`;
  return `${word}s`;
}

export function perBulkLabel(baseUnit: string, bulkUnit: string): string {
  const plural = unitPlural(baseUnit);
  return `${plural.charAt(0).toUpperCase()}${plural.slice(1)} per ${bulkUnit.trim().toLowerCase() || "bulk"}`;
}

export function productFormFromEditing(editingProduct: Product): Product {
  return {
    id: editingProduct.id || "",
    name: editingProduct.name || "",
    genericName: editingProduct.genericName || "",
    category: editingProduct.category || "",
    nafdacNumber: editingProduct.nafdacNumber || "",
    strength: editingProduct.strength || "",
    location: editingProduct.location || "",
    dosageForm: editingProduct.dosageForm || "",
    manufacturer: editingProduct.manufacturer || "",
    sellingPrice: editingProduct.sellingPrice || 0,
    reorderLevel: editingProduct.reorderLevel || 0,
    maxStockLevel: editingProduct.maxStockLevel ?? null,
    barcode: editingProduct.barcode || "",
    baseUnit: editingProduct.baseUnit || "Unit",
    bulkUnit: editingProduct.bulkUnit || "",
    unitsPerBulk: editingProduct.unitsPerBulk || 1,
    status: editingProduct.status || "active",
    showOnline: Boolean(editingProduct.showOnline && !editingProduct.isControlled),
    requiresPrescription: editingProduct.requiresPrescription || false,
    isControlled: editingProduct.isControlled || false,
    trackStock: editingProduct.trackStock !== false,
    unitTracking: editingProduct.unitTracking ?? null,
    defaultCostPrice: editingProduct.defaultCostPrice ?? null,
    variantGroup: editingProduct.variantGroup || "",
    isAddon: editingProduct.isAddon === true,
    greenbookProductId: editingProduct.greenbookProductId ?? null,
    costPrice: editingProduct.costPrice || 0,
    stockQuantity: editingProduct.stockQuantity || 0,
    batchNumber: editingProduct.batchNumber || "",
    expiryDate: editingProduct.expiryDate || "",
  };
}

function readCachedSuggestions(): typeof FORM_SUGGESTIONS {
  if (typeof window === "undefined") return FORM_SUGGESTIONS;
  try {
    const cached = localStorage.getItem(STORAGE_KEYS.suggestions);
    if (cached) return JSON.parse(cached) as typeof FORM_SUGGESTIONS;
  } catch (e) {
    console.error("Failed to parse cached suggestions", e);
  }
  return FORM_SUGGESTIONS;
}

const mergeAndUnique = (arr1: string[] = [], arr2: string[] = []) =>
  Array.from(new Set([...arr1, ...arr2]));

function buildBaseSuggestions(
  isPharmacy: boolean,
  showRetailSuggestions: boolean,
): Omit<ProductSuggestions, "suppliers"> {
  const baseSuggestions = readCachedSuggestions();
  const pharmList = baseSuggestions.store || FORM_SUGGESTIONS.store;
  const retailList = baseSuggestions.retail || FORM_SUGGESTIONS.retail;
  const pharmNames = pharmList.products?.map((p) => p.name) || [];
  const retailNames = retailList.products?.map((p) => p.name) || [];

  if (!isPharmacy) return { ...retailList, names: retailNames };
  if (!showRetailSuggestions) return { ...pharmList, names: pharmNames };
  return {
    names: mergeAndUnique(pharmNames, retailNames),
    generics: pharmList.generics || [],
    categories: mergeAndUnique(pharmList.categories, retailList.categories),
    manufacturers: mergeAndUnique(
      pharmList.manufacturers,
      retailList.manufacturers,
    ),
    strengths: pharmList.strengths || [],
    dosageForms: pharmList.dosageForms || [],
  };
}

export function useProductSuggestions(
  isPharmacy: boolean,
  showRetailSuggestions: boolean,
): ProductSuggestions {
  const [suppliers, setSuppliers] = useState<string[]>([]);

  useEffect(() => {
    getSupplierNames().then(setSuppliers).catch(console.error);
  }, []);

  const baseSuggestions = useMemo(
    () => buildBaseSuggestions(isPharmacy, showRetailSuggestions),
    [isPharmacy, showRetailSuggestions],
  );

  return useMemo(
    () => ({ ...baseSuggestions, suppliers }),
    [baseSuggestions, suppliers],
  );
}

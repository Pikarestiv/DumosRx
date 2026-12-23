import type { ProductViewModel, ProductWithDetails } from "@/lib/types/product";

export type Product = ProductViewModel;

// Helper to transform API/Local response to UI model (camelCase)
export const transformProduct = (apiData: ProductWithDetails): Product => {
  const tracksStock = apiData.track_stock !== 0;
  const defaultCostPrice =
    apiData.default_cost_price !== null && apiData.default_cost_price !== undefined
      ? Number(apiData.default_cost_price)
      : null;
  return {
    id: apiData.id,
    name: apiData.name,
    genericName: apiData.generic_name || "",
    // A raw category_id with no matching category_name means the referenced category row was deleted out from under this product.
    category: apiData.category_name || "Uncategorized",
    categoryId: apiData.category_id || null,
    categoryName: apiData.category_name || null,
    nafdacNumber: apiData.nafdac_number || "",
    strength: apiData.strength || "",
    location: apiData.location || "",
    dosageForm: apiData.dosage_form || "",
    manufacturer: apiData.manufacturer || "",
    costPrice: tracksStock ? (Number(apiData.cost_price) || 0) : (defaultCostPrice ?? 0),
    defaultCostPrice,
    sellingPrice: Number(apiData.selling_price) || 0,
    stockQuantity: Number(apiData.stock_quantity) || 0,
    reorderLevel: Number(apiData.reorder_level) || 0,
    expiryDate: apiData.expiry_date && apiData.expiry_date !== "null"
      ? new Date(apiData.expiry_date as string).toISOString().split("T")[0]
      : "",
    batchNumber: apiData.batch_number || "",
    barcode: apiData.barcode || "",
    baseUnit: apiData.base_unit || "Unit",
    bulkUnit: apiData.bulk_unit || "",
    unitsPerBulk: Number(apiData.units_per_bulk) || 1,
    lastAuditedAt: apiData.last_audited_at || null,
    missingExpiryBatches: Number(apiData.missing_expiry_batches) || 0,
    lastBoughtPrice:
      apiData.last_bought_price !== null && apiData.last_bought_price !== undefined
        ? Number(apiData.last_bought_price)
        : null,
    activeBatchCount: Number(apiData.active_batch_count) || 0,
    showOnline: apiData.show_online === 1,
    imageKey: apiData.image_key ?? null,
    requiresPrescription: apiData.requires_prescription === 1,
    isControlled: apiData.is_controlled === 1,
    trackStock: tracksStock,
    unitTracking: tracksStock && (apiData.unit_tracking === "imei" || apiData.unit_tracking === "serial") ? apiData.unit_tracking : null,
    variantGroup: apiData.variant_group || "",
    isAddon: apiData.is_addon === 1,
    status: (() => {
      if (!tracksStock) return "active";
      const stock = Number(apiData.stock_quantity) || 0;
      const reorder = Number(apiData.reorder_level) || 0;
      const hasValidExpiry = apiData.expiry_date && apiData.expiry_date !== "null";
      const expiry = hasValidExpiry ? new Date(apiData.expiry_date as string) : null;
      const now = new Date();

      if (expiry && !isNaN(expiry.getTime()) && expiry < now) return "expired";
      if (stock <= 0) return "out_of_stock";
      if (stock <= reorder) return "low_stock";
      return "active";
    })(),
  };
};

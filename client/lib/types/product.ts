import type { ProductAddonInput } from "@/lib/db/queries/product-addons";

export interface Product {
  id: string;
  name: string;
  generic_name?: string;
  category_id?: string;
  category_name?: string;
  nafdac_number?: string;
  strength?: string;
  dosage_form?: string;
  manufacturer?: string;
  barcode?: string;
  base_unit?: string;
  bulk_unit?: string;
  units_per_bulk?: number;
  cost_price?: number;
  default_cost_price?: number | null;
  selling_price?: number;
  reorder_level?: number;
  max_stock_level?: number | null;
  show_online?: number;
  requires_prescription?: number;
  is_controlled?: number;
  image_key?: string | null;
  location?: string | null;
  track_stock?: number | null;
  unit_tracking?: "imei" | "serial" | null;
  is_available?: number | null;
  variant_group?: string | null;
  is_addon?: number | null;
  addons?: ProductAddonInput[];
}

// Row shape returned by getProductsWithDetails():
// Rationale: docs/CLIENT_LIB_COMMENTS.md#types-product-ts-L23
export interface ProductWithDetails extends Product {
  category_name?: string;
  stock_quantity?: number;
  expiry_date?: string | null;
  batch_number?: string;
  batch_locations?: string | null;
  all_batch_numbers?: string | null;
  last_audited_at?: string | null;
  last_bought_price?: number | null;
  missing_expiry_batches?: number;
  active_batch_count?: number | null;
}

// Row shape returned by getProductsWithStock()'s raw query:
// Rationale: docs/CLIENT_LIB_COMMENTS.md#types-product-ts-L35
export interface ProductWithStockRow extends Product {
  category_name?: string;
  stock_quantity?: number;
  batch_number?: string;
  avg_cost_price?: number;
  last_bought_price?: number | null;
}

export interface POSProduct {
  id: string;
  name: string;
  generic_name: string;
  strength: string;
  unit_price: number;
  stock: number;
  cost_price?: number | null;
  default_cost_price?: number | null;
  barcode?: string;
  batch_number?: string;
  category_id?: string;
  category_name?: string;
  reorder_level?: number;
  image_key?: string | null;
  track_stock?: boolean;
  unit_tracking?: "imei" | "serial" | null;
  is_available?: boolean;
  variant_group?: string | null;
  is_addon?: boolean;
}

/** snake_case payload built by AddProductDialog's submit handler: the shape
 * createProduct()/updateProduct() actually insert into the `products` table. */
export interface NewProductPayload {
  [key: string]: unknown;
  id?: string;
  name: string;
  generic_name?: string;
  category_id?: string | null;
  nafdac_number?: string;
  strength?: string;
  dosage_form?: string;
  manufacturer?: string;
  selling_price?: number;
  default_cost_price?: number | null;
  reorder_level?: number;
  max_stock_level?: number | null;
  barcode?: string;
  base_unit?: string;
  bulk_unit?: string;
  units_per_bulk?: number;
  location?: string | null;
  is_active?: number;
  show_online?: number;
  requires_prescription?: number;
  is_controlled?: number;
  track_stock?: number | null;
  is_available?: number | null;
  variant_group?: string | null;
  is_addon?: number | null;
  addons?: ProductAddonInput[];
}

export interface ProductViewModel {
  id: string;
  name: string;
  genericName: string;
  category: string;
  categoryId?: string | null;
  categoryName?: string | null;
  nafdacNumber: string;
  strength: string;
  dosageForm: string;
  manufacturer: string;
  costPrice: number;
  defaultCostPrice?: number | null;
  sellingPrice: number;
  stockQuantity: number;
  reorderLevel: number;
  maxStockLevel?: number | null;
  expiryDate: string | null;
  batchNumber: string;
  barcode: string;
  baseUnit: string;
  bulkUnit: string;
  unitsPerBulk: number;
  status: "active" | "inactive" | "expired" | "low_stock" | "out_of_stock";
  showOnline: boolean;
  requiresPrescription: boolean;
  isControlled: boolean;
  lastAuditedAt?: string | null;
  lastBoughtPrice?: number | null;
  activeBatchCount?: number;
  imageKey?: string | null;
  location?: string;
  missingExpiryBatches?: number;
  trackStock?: boolean;
  unitTracking?: "imei" | "serial" | null;
  variantGroup?: string;
  isAddon?: boolean;
  greenbookProductId?: number | null;
}

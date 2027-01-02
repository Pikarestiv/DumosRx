import { formatFilterLabel } from "@/components/ui/filter-pill";
import type { StockAttentionIds } from "@/lib/db/queries/stock-attention";
import type { Product } from "./types";

export interface CatalogStatusCounts {
  owed: number;
  duplicates: number;
  missingExpiry: number;
  expired: number;
  expiring: number;
  soldOutOfStock: number;
  soldLowStock: number;
  overStock: number;
}

export function catalogStatusLabel(status: string, counts: CatalogStatusCounts): string {
  switch (status) {
    case "stock_owed":
      return `Stock Owed (${counts.owed})`;
    case "possible_duplicates":
      return `Possible Duplicates (${counts.duplicates})`;
    case "missing_expiry":
      return `Missing Expiry (${counts.missingExpiry})`;
    case "expired":
      return `Expired (${counts.expired})`;
    case "expiring_soon":
      return `Expiring Soon (${counts.expiring})`;
    case "sold_out_of_stock":
      return `Out of Stock, Sold in 30 Days (${counts.soldOutOfStock})`;
    case "sold_low_stock":
      return `Low Stock, Sold in 30 Days (${counts.soldLowStock})`;
    case "over_stock":
      return `Over-stocked (${counts.overStock})`;
    default:
      return formatFilterLabel(status);
  }
}

interface StatusContext {
  owedByProduct: ReadonlyMap<string, number>;
  duplicateIds: ReadonlySet<string>;
  attention: StockAttentionIds;
}

export function matchesCatalogStatus(product: Product, status: string, { owedByProduct, duplicateIds, attention }: StatusContext): boolean {
  switch (status) {
    case "all":
      return true;
    case "low_stock":
      return product.trackStock !== false && product.stockQuantity <= product.reorderLevel;
    case "expired":
      return attention.expired.has(product.id);
    case "expiring_soon":
      return attention.expiring.has(product.id);
    case "sold_out_of_stock":
      return attention.outOfStock.has(product.id);
    case "sold_low_stock":
      return attention.lowStock.has(product.id);
    case "over_stock":
      return attention.overStock.has(product.id);
    case "missing_expiry":
      return (product.missingExpiryBatches ?? 0) > 0;
    case "stock_owed":
      return (owedByProduct.get(product.id) ?? 0) > 0;
    case "possible_duplicates":
      return duplicateIds.has(product.id);
    default:
      return product.status === status;
  }
}

import { formatMoney } from "@/lib/utils/currency";
import type { CatalogPriceStat } from "@/lib/types/admin-catalog";

export const formatCatalogAmount = (value: string, currency: string | null) => formatMoney(Number(value), currency);

export const hasPositivePrice = (value: string | null): value is string => value !== null && Number(value) > 0;

export const pricedStoreTotal = (price: CatalogPriceStat[]) => price.reduce((sum, stat) => sum + stat.stores, 0);

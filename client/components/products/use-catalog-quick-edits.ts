import { useCallback } from "react";
import { toast } from "sonner";
import { useQuickEditProductMutation } from "@/lib/hooks/use-product-quick-edit-mutation";
import { maxStockLevelError } from "./add-product-form-state";
import type { Product } from "./types";

export function runWithErrorToast(task: () => Promise<void>, failureMessage: string) {
  task().catch(() => toast.error(failureMessage));
}

export function useCatalogQuickEdits(onProductUpdated: () => void) {
  const { mutateAsync: quickEditProduct } = useQuickEditProductMutation();

  const saveCategory = useCallback(
    (product: Product, category: string) =>
      runWithErrorToast(async () => {
        await quickEditProduct({ id: product.id, category });
        onProductUpdated();
      }, "Failed to update category. Please try again."),
    [quickEditProduct, onProductUpdated],
  );

  const saveSellingPrice = useCallback(
    (product: Product, sellingPrice: number) =>
      runWithErrorToast(async () => {
        await quickEditProduct({ id: product.id, sellingPrice });
        onProductUpdated();
      }, "Failed to update selling price. Please try again."),
    [quickEditProduct, onProductUpdated],
  );

  const saveReorderLevel = useCallback(
    (product: Product, reorderLevel: number) => {
      if (maxStockLevelError({ ...product, reorderLevel })) {
        toast.error(`The restock point can't be above this product's maximum stock (${product.maxStockLevel}).`);
        return;
      }
      runWithErrorToast(async () => {
        await quickEditProduct({ id: product.id, reorderLevel });
        onProductUpdated();
      }, "Failed to update reorder level. Please try again.");
    },
    [quickEditProduct, onProductUpdated],
  );

  return { saveCategory, saveSellingPrice, saveReorderLevel };
}

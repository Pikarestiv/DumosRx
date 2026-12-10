import { toast } from "sonner";
import { useStore } from "@/lib/context/store-context";
import {
  useSaveProductMutation,
  StockTrackingBlockedError,
  AddonConflictError,
} from "@/lib/hooks/use-save-product-mutation";
import type { NewProductPayload } from "@/lib/types/product";

interface UseAddProductProps {
  refetch: () => void;
  setShowAddDialog: (open: boolean) => void;
  savedToastSuffix?: string;
}

export function useAddProduct({
  refetch,
  setShowAddDialog,
  savedToastSuffix,
}: UseAddProductProps) {
  const { t } = useStore();
  const saveProductMutation = useSaveProductMutation();

  /** `onSaved` lets the dialog clear its form only after the save actually
   * landed, so a failed save leaves everything the user typed intact. */
  const handleAddProduct = (
    payload: NewProductPayload,
    keepOpen?: boolean,
    onSaved?: () => void,
  ) => {
    if (saveProductMutation.isPending) return;
    saveProductMutation.mutate(
      { payload },
      {
        onSuccess: ({ isEditing }) => {
          const saved = isEditing ? `${t("product")} updated successfully` : `${t("product")} added successfully`;
          toast.success(savedToastSuffix ? `${saved}. ${savedToastSuffix}` : saved);
          refetch();
          if (!keepOpen) {
            setShowAddDialog(false);
          }
          onSaved?.();
        },
        onError: (error) => {
          console.error(`Failed to save ${t("product")}:`, error);
          const isDomainError =
            error instanceof StockTrackingBlockedError || error instanceof AddonConflictError;
          toast.error(isDomainError ? error.message : `Failed to save ${t("product")}.`);
        },
      },
    );
  };

  return { handleAddProduct, isSaving: saveProductMutation.isPending };
}

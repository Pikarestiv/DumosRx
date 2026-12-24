import { useRef } from "react";
import { useIsMutating, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BATCH_ALREADY_REVERTED, BATCH_MISSING, bulkErrorMessage, skippedSummary } from "@/lib/catalog-bulk-messages";
import { CATALOG_KEY, useCatalogBatchRevert, useCatalogBulkDecision } from "@/lib/hooks/use-admin-catalog";
import type { CatalogBulkInput } from "@/lib/types/admin-catalog";
import { ACTION_FAILED, BUSY_MESSAGE, BUSY_TOAST_ID, REVERT_REJECTED, UNDO_TOAST_MS } from "./use-catalog-actions";

const MUTATION_FILTER = { mutationKey: [CATALOG_KEY] };

const failure = (error: unknown) => {
  const response = (error as { response?: { status?: number; data?: { code?: unknown } } } | null)?.response;
  return { status: response?.status, code: typeof response?.data?.code === "string" ? response.data.code : null };
};

const applyErrorMessage = (error: unknown) => {
  const { status, code } = failure(error);
  return status === 422 ? bulkErrorMessage(code) : ACTION_FAILED;
};

const undoErrorMessage = (error: unknown) => {
  const { status, code } = failure(error);
  if (status === 404) return BATCH_MISSING;
  if (status !== 422) return ACTION_FAILED;
  return code === "batch_already_reverted" ? BATCH_ALREADY_REVERTED : REVERT_REJECTED;
};

export function useCatalogBulk() {
  const queryClient = useQueryClient();
  const inFlight = useIsMutating(MUTATION_FILTER);
  const bulkMutation = useCatalogBulkDecision();
  const revertMutation = useCatalogBatchRevert();
  const submitting = useRef(false);
  const undoing = useRef(false);

  const refuseWhileSaving = () => {
    toast.info(BUSY_MESSAGE, { id: BUSY_TOAST_ID });
    return false;
  };

  const undo = async (batchId: string, message: string, description?: string) => {
    if (queryClient.isMutating(MUTATION_FILTER) > 0) {
      offerUndo(message, batchId, description);
      return refuseWhileSaving();
    }
    if (undoing.current) return false;
    undoing.current = true;
    try {
      const { reverted } = await revertMutation.mutateAsync(batchId);
      toast.success(`Undone: ${reverted} ${reverted === 1 ? "change" : "changes"} reverted`);
      return true;
    } catch (error) {
      toast.error(undoErrorMessage(error));
      return false;
    } finally {
      undoing.current = false;
    }
  };

  const offerUndo = (message: string, batchId: string, description?: string) =>
    toast.success(message, { description, duration: UNDO_TOAST_MS, action: { label: "Undo", onClick: () => void undo(batchId, message, description) } });

  const apply = async (input: CatalogBulkInput) => {
    if (submitting.current) return false;
    if (queryClient.isMutating(MUTATION_FILTER) > 0) return refuseWhileSaving();
    submitting.current = true;
    try {
      const result = await bulkMutation.mutateAsync(input);
      const message = result.applied === 0 ? "Nothing was applied" : `Applied ${result.applied}`;
      const description = skippedSummary(result.skipped);
      if (result.batch_id) offerUndo(message, result.batch_id, description);
      else toast.info(message, { description });
      return true;
    } catch (error) {
      toast.error(applyErrorMessage(error));
      return false;
    } finally {
      submitting.current = false;
    }
  };

  return { busy: inFlight > 0, apply };
}

import { useRef } from "react";
import { useIsMutating, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { UNDO_DONE, undoErrorMessage } from "@/lib/catalog-decision-copy";
import { CATALOG_KEY, useCatalogBatchRevert, useCatalogRevert } from "@/lib/hooks/use-admin-catalog";
import type { CatalogRecentDecision } from "@/lib/types/admin-catalog";
import { BUSY_MESSAGE, BUSY_TOAST_ID } from "./use-catalog-actions";

const MUTATION_FILTER = { mutationKey: [CATALOG_KEY] };

export function useDecisionUndo() {
  const queryClient = useQueryClient();
  const inFlight = useIsMutating(MUTATION_FILTER);
  const batchRevert = useCatalogBatchRevert();
  const singleRevert = useCatalogRevert();
  const undoing = useRef(false);

  const undo = async (entry: CatalogRecentDecision) => {
    if (undoing.current) return false;
    if (queryClient.isMutating(MUTATION_FILTER) > 0) {
      toast.info(BUSY_MESSAGE, { id: BUSY_TOAST_ID });
      return false;
    }
    undoing.current = true;
    try {
      if (entry.kind === "batch" && entry.batch_id) await batchRevert.mutateAsync(entry.batch_id);
      else await singleRevert.mutateAsync(entry.decision_ids[0]);
      toast.success(UNDO_DONE);
      return true;
    } catch (error) {
      toast.error(undoErrorMessage(error, entry.kind));
      void queryClient.invalidateQueries({ queryKey: [CATALOG_KEY] });
      return false;
    } finally {
      undoing.current = false;
    }
  };

  return { busy: inFlight > 0, undo };
}

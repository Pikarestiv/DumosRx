import { useIsMutating, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { isOwnerField } from "@/lib/catalog-edit";
import {
  CATALOG_KEY,
  useCatalogArchive,
  useCatalogMerge,
  useCatalogOverride,
  useCatalogRecordDecision,
  useCatalogRevert,
} from "@/lib/hooks/use-admin-catalog";
import type { CatalogDecision, CatalogDecisionInput, CatalogTarget } from "@/lib/types/admin-catalog";

export const MERGE_REJECTED = "This merge can't be applied right now.";
export const SAVE_REJECTED = "That change can't be applied. Check the value and try again.";
export const DECISION_REJECTED = "That decision can't be applied right now.";
export const REVERT_REJECTED = "This can't be undone right now. Undo the later change first.";
export const ACTION_FAILED = "Something went wrong. Please try again.";
export const BUSY_MESSAGE = "Another change is still saving. Try again in a moment.";
export const BUSY_TOAST_ID = "catalog-busy";
export const UNDO_TOAST_MS = 10000;

const MUTATION_FILTER = { mutationKey: [CATALOG_KEY] };

const errorStatus = (error: unknown): number | undefined =>
  (error as { response?: { status?: number } } | null)?.response?.status;

export function useCatalogActions() {
  const queryClient = useQueryClient();
  const inFlight = useIsMutating(MUTATION_FILTER);
  const overrideMutation = useCatalogOverride();
  const archiveMutation = useCatalogArchive();
  const mergeMutation = useCatalogMerge();
  const decisionMutation = useCatalogRecordDecision();
  const revertMutation = useCatalogRevert();

  const saving = () => queryClient.isMutating(MUTATION_FILTER) > 0;

  const refuseWhileSaving = () => {
    toast.info(BUSY_MESSAGE, { id: BUSY_TOAST_ID });
    return false;
  };

  const offerUndo = (message: string, decision: CatalogDecision) =>
    toast.success(message, { duration: UNDO_TOAST_MS, action: { label: "Undo", onClick: () => void undo(message, decision) } });

  const undo = async (message: string, decision: CatalogDecision) => {
    if (saving()) {
      offerUndo(message, decision);
      return refuseWhileSaving();
    }
    return run(() => revertMutation.mutateAsync(decision.id), "Change undone", REVERT_REJECTED, false);
  };

  const run = async (call: () => Promise<CatalogDecision>, message: string, rejected: string, undoable = true) => {
    if (saving()) return refuseWhileSaving();
    try {
      const decision = await call();
      if (undoable) offerUndo(message, decision);
      else toast.success(message);
      return true;
    } catch (error) {
      toast.error(errorStatus(error) === 422 ? rejected : ACTION_FAILED);
      return false;
    }
  };

  return {
    busy: inFlight > 0,
    override: (args: { target: CatalogTarget; id: string; field: string; value: string }) =>
      isOwnerField(args.target, args.field)
        ? run(() => overrideMutation.mutateAsync(args), "Saved as You", SAVE_REJECTED)
        : Promise.resolve(false),
    archive: (args: { target: CatalogTarget; id: string }) =>
      run(() => archiveMutation.mutateAsync(args), "Archived", ACTION_FAILED),
    merge: (args: { target: CatalogTarget; absorbedId: string; survivorId: string }) =>
      run(() => mergeMutation.mutateAsync(args), "Merged", MERGE_REJECTED),
    decide: (input: CatalogDecisionInput, message: string) =>
      run(() => decisionMutation.mutateAsync(input), message, DECISION_REJECTED),
    revert: (decisionId: string, message: string) =>
      run(() => revertMutation.mutateAsync(decisionId), message, REVERT_REJECTED, false),
  };
}

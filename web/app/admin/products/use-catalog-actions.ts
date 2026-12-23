import { toast } from "sonner";
import { isOwnerField } from "@/lib/catalog-edit";
import {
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
export const ACTION_FAILED = "Something went wrong. Please try again.";

const errorStatus = (error: unknown): number | undefined =>
  (error as { response?: { status?: number } } | null)?.response?.status;

export function useCatalogActions() {
  const overrideMutation = useCatalogOverride();
  const archiveMutation = useCatalogArchive();
  const mergeMutation = useCatalogMerge();
  const decisionMutation = useCatalogRecordDecision();
  const revertMutation = useCatalogRevert();

  const undo = (decision: CatalogDecision) => {
    revertMutation.mutateAsync(decision.id).then(
      () => toast.success("Change undone"),
      () => toast.error(ACTION_FAILED),
    );
  };

  const run = async (call: () => Promise<CatalogDecision>, message: string, rejected: string) => {
    try {
      const decision = await call();
      toast.success(message, { action: { label: "Undo", onClick: () => undo(decision) } });
      return true;
    } catch (error) {
      toast.error(errorStatus(error) === 422 ? rejected : ACTION_FAILED);
      return false;
    }
  };

  return {
    busy: [overrideMutation, archiveMutation, mergeMutation, decisionMutation, revertMutation].some((m) => m.isPending),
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
  };
}

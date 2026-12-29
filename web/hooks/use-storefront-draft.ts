import { useEffect, useState } from "react";
import { toast } from "sonner";

import { useUpdateStoreStorefrontSettingsMutation } from "@/lib/api/admin-hooks";
import {
  draftFrom,
  draftIsValid,
  hasTransferFields,
  storefrontChanges,
  toSettings,
  transferSuggestion,
  type StorefrontDraft,
  type TransferSuggestion,
} from "@/lib/admin/storefront-draft";
import type { AdminStoreDetail } from "@/lib/types/admin-store-detail";

interface DraftState {
  saved: StorefrontDraft;
  draft: StorefrontDraft;
  suggestion: TransferSuggestion | null;
  notePrefilled: boolean;
  version: number;
}

const FIELD_KEYS: (keyof StorefrontDraft)[] = ["bankName", "accountNumber", "accountName"];

function initial(store: AdminStoreDetail, version: number): DraftState {
  const saved = draftFrom(store.storefront);
  const suggestion = transferSuggestion(store.storefront);
  const draft = suggestion?.kind === "split" ? { ...saved, ...suggestion.fields } : saved;
  return { saved, draft, suggestion, notePrefilled: false, version };
}

export function useStorefrontDraft(store: AdminStoreDetail) {
  const [state, setState] = useState(() => initial(store, 0));
  const save = useUpdateStoreStorefrontSettingsMutation();
  const legacy = !hasTransferFields(store.storefront);
  const changes = storefrontChanges(state.saved, state.draft, store.store_type);
  const dirty = changes.length > 0;

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const update = (patch: Partial<StorefrontDraft>) =>
    setState((prev) => {
      const prefill = prev.suggestion?.kind === "unsplit" && !prev.notePrefilled && FIELD_KEYS.some((key) => key in patch);
      const note = prefill && prev.suggestion?.kind === "unsplit" && prev.draft.transferNote === "" ? { transferNote: prev.suggestion.text } : {};
      return { ...prev, draft: { ...prev.draft, ...note, ...patch }, notePrefilled: prev.notePrefilled || prefill };
    });

  const discard = () => setState((prev) => initial(store, prev.version + 1));

  const submit = () => {
    const sent = state.draft;
    save.mutate(
      { id: store.id, settings: toSettings(state.saved, sent, legacy) },
      {
        onSuccess: () => {
          setState((prev) => ({ ...prev, saved: sent, suggestion: null, version: prev.version + 1 }));
          toast.success("Saved. Changes go live at the next rebuild.");
        },
        onError: (error) =>
          toast.error(error instanceof Error && error.message ? error.message : "Could not save the storefront settings"),
      },
    );
  };

  return {
    ...state,
    legacy,
    changes,
    valid: draftIsValid(state.draft),
    saving: save.isPending,
    update,
    discard,
    submit,
  };
}

export type StorefrontDraftApi = ReturnType<typeof useStorefrontDraft>;

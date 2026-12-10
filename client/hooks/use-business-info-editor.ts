import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import type { SettingsState } from "@/hooks/use-settings";
import { useStore, type StoreProfile } from "@/lib/context/store-context";
import { useFeatureGate } from "@/lib/hooks/use-feature-gate";
import { useUnsavedEdit } from "@/lib/hooks/use-unsaved-edit";
import {
  PROFILE_FORM_FIELD_IDS,
  getBusinessProfileCompleteness,
} from "@/lib/business-profile-completeness";

const SAVED_FLASH_MS = 1800;

function subscribeToHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

export function useBusinessInfoEditor(s: SettingsState) {
  const { updateStoreProfile } = useStore();
  const { withRestriction, getUpgradeMessage } = useFeatureGate();
  const hash = useSyncExternalStore(subscribeToHash, () => window.location.hash.slice(1), () => "");

  const [editingChoice, setEditingChoice] = useState<boolean | null>(null);
  const [pcnChoice, setPcnChoice] = useState<boolean | null>(null);
  const [focusFieldId, setFocusFieldId] = useState<string | null>(null);
  const [isConfirmingDiscard, setIsConfirmingDiscard] = useState(false);
  const [showSaved, setShowSaved] = useState(false);
  const savedTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(savedTimer.current), []);

  const isEditing = editingChoice ?? PROFILE_FORM_FIELD_IDS.has(hash);
  const isEditingPcn = pcnChoice ?? hash === "pcn";
  const stored = s.storeProfile;

  const editableFields: [string, string | undefined, (value: string) => void][] = [
    [s.localName, stored?.name, s.setLocalName],
    [s.localAddress, stored?.address, s.setLocalAddress],
    [s.localPhone, stored?.phone, s.setLocalPhone],
    [s.localEmail, stored?.email, s.setLocalEmail],
    [s.localRegistrationNumber, stored?.registration_number, s.setLocalRegistrationNumber],
    [s.localTaxNumber, stored?.tax_number, s.setLocalTaxNumber],
  ];
  const isDirty = editableFields.some(([local, saved]) => local !== (saved ?? ""));
  useUnsavedEdit(isEditing && isDirty);

  const completeness = getBusinessProfileCompleteness(stored, s.storeType);

  const leaveEditing = () => {
    setEditingChoice(false);
    setFocusFieldId(null);
    setIsConfirmingDiscard(false);
  };

  const focusField = (fieldId: string) => {
    if (fieldId === "pcn") {
      setPcnChoice(true);
      return;
    }
    setFocusFieldId(fieldId);
    setEditingChoice(true);
  };

  const flashSaved = () => {
    setShowSaved(true);
    window.clearTimeout(savedTimer.current);
    savedTimer.current = window.setTimeout(() => setShowSaved(false), SAVED_FLASH_MS);
  };

  const saveStoreSetting = (data: Partial<StoreProfile>, apply: () => void) =>
    withRestriction(() => {
      apply();
      void updateStoreProfile(data);
      flashSaved();
    })();

  return {
    isEditing,
    isDirty,
    focusFieldId,
    completeness,
    startEditing: () => focusField("store-name"),
    focusField,
    requestCancel: () => (isDirty ? setIsConfirmingDiscard(true) : leaveEditing()),
    isConfirmingDiscard,
    keepEditing: () => setIsConfirmingDiscard(false),
    discardChanges: () => {
      editableFields.forEach(([, saved, setLocal]) => setLocal(saved ?? ""));
      leaveEditing();
    },
    save: withRestriction(() => {
      s.handleSaveProfile();
      leaveEditing();
    }),
    showSaved,
    isEditingPcn,
    openPcn: () => setPcnChoice(true),
    cancelPcn: () => {
      s.setLocalPcn(stored?.pcn_license ?? "");
      setPcnChoice(false);
    },
    savePcn: () =>
      saveStoreSetting({ pcn_license: s.localPcn }, () => setPcnChoice(false)),
    toggleRetailSuggestions: (checked: boolean) =>
      saveStoreSetting({ show_retail_suggestions: checked ? 1 : 0 }, () =>
        s.setShowRetailSuggestions(checked),
      ),
    toggleLoyalty: (checked: boolean) => {
      if (!s.canAccessLoyaltyProgramPlan) {
        toast.error(
          getUpgradeMessage(
            "loyalty_program",
            "Upgrade to a premium plan to use the Loyalty Program.",
          ),
        );
        return;
      }
      saveStoreSetting({ loyalty_program_enabled: checked ? 1 : 0 }, () =>
        s.setLoyaltyProgramEnabled(checked),
      );
    },
  };
}

export type BusinessInfoEditor = ReturnType<typeof useBusinessInfoEditor>;

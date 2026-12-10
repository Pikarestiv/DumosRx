import { BusinessVerticalCard } from "@/components/settings/store/business-vertical-card";
import { BusinessProfileView } from "@/components/settings/store/business-profile-view";
import { BusinessProfileEditForm } from "@/components/settings/store/business-profile-edit-form";
import { ProfileCompletenessCard } from "@/components/settings/store/profile-completeness-card";
import { StoreSettingsGroup } from "@/components/settings/store/store-settings-group";
import { TaxCurrencySection } from "@/components/settings/store/tax-currency-section";
import type { SettingsState } from "@/hooks/use-settings";
import { useBusinessInfoEditor } from "@/hooks/use-business-info-editor";
import { useScrollToHashTarget } from "@/lib/hooks/use-scroll-to-hash-target";

export function BusinessInfoPanel(s: SettingsState) {
  useScrollToHashTarget();
  const editor = useBusinessInfoEditor(s);

  if (editor.isEditing) {
    return <BusinessProfileEditForm s={s} editor={editor} />;
  }

  return (
    <>
      <ProfileCompletenessCard
        completeness={editor.completeness}
        onComplete={editor.focusField}
      />
      <BusinessProfileView
        s={s}
        onEdit={editor.startEditing}
        onAddField={editor.focusField}
      >
        <StoreSettingsGroup
          storeType={s.storeType}
          pcn={{
            value: s.localPcn,
            onChange: s.setLocalPcn,
            isEditing: editor.isEditingPcn,
            onOpen: editor.openPcn,
            onCancel: editor.cancelPcn,
            onSave: editor.savePcn,
          }}
          loyalty={{ checked: s.loyaltyProgramEnabled, onChange: editor.toggleLoyalty }}
          retailSuggestions={{
            checked: s.showRetailSuggestions,
            onChange: editor.toggleRetailSuggestions,
          }}
          showSaved={editor.showSaved}
        />
      </BusinessProfileView>
      <TaxCurrencySection />
      <BusinessVerticalCard
        storeType={s.storeType}
        storeName={s.storeProfile?.name ?? ""}
        handleSwitchVertical={s.handleSwitchVertical}
      />
    </>
  );
}

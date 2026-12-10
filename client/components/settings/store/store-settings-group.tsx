import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type { StoreType } from "@/lib/context/store-context";
import { SettingRow, WRAP_ROW, WRAP_ROW_TEXT } from "@/components/settings/shared/settings-card";
import { SavedPill } from "@/components/settings/shared/settings-controls";

interface SwitchSetting {
  checked: boolean;
  onChange: (checked: boolean) => void;
}

interface PcnSetting {
  value: string;
  onChange: (value: string) => void;
  isEditing: boolean;
  onOpen: () => void;
  onCancel: () => void;
  onSave: () => void;
}

interface StoreSettingsGroupProps {
  storeType: StoreType;
  pcn: PcnSetting;
  loyalty?: SwitchSetting;
  retailSuggestions?: SwitchSetting;
  showSaved: boolean;
}

function PcnControl({ pcn }: { pcn: PcnSetting }) {
  if (pcn.isEditing) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Input
          id="pcn"
          aria-label="PCN licence number"
          placeholder="e.g. PCN/PREM/12345"
          autoFocus
          value={pcn.value}
          onChange={(e) => pcn.onChange(e.target.value)}
          className="w-52"
        />
        <Button
          type="button"
          size="field"
          variant="outline"
          onClick={pcn.onCancel}
          className="cursor-pointer"
        >
          Cancel
        </Button>
        <Button
          type="button"
          size="field"
          onClick={pcn.onSave}
          className="cursor-pointer"
        >
          Save
        </Button>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-3">
      {pcn.value && <span className="text-sm">{pcn.value}</span>}
      <Button
        type="button"
        variant="link"
        onClick={pcn.onOpen}
        className="h-auto p-0 font-medium cursor-pointer"
      >
        {pcn.value ? "Change" : "+ Add licence number"}
      </Button>
    </div>
  );
}

export function StoreSettingsGroup({
  storeType,
  pcn,
  loyalty,
  retailSuggestions,
  showSaved,
}: StoreSettingsGroupProps) {
  const isPharmacy = storeType === "pharmacy";
  if (!loyalty && !isPharmacy) return null;
  const showRetail = isPharmacy && retailSuggestions;

  return (
    <div className="rounded-b-3xl border-t border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/30">
      <div className={`${WRAP_ROW} items-start px-5 pt-5 pb-1 sm:px-6`}>
        <div className={WRAP_ROW_TEXT}>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Store settings
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            These save as soon as you change them.
          </p>
        </div>
        <SavedPill show={showSaved} />
      </div>

      <div className="divide-y divide-slate-100 dark:divide-slate-800">
        {isPharmacy && (
          <SettingRow
            title="PCN premises licence number"
            badge={
              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                Pharmacies
              </span>
            }
            description="Your Pharmacy Council of Nigeria licence for this location."
          >
            <PcnControl pcn={pcn} />
          </SettingRow>
        )}

        {loyalty && (
          <SettingRow
            title="Loyalty program"
            titleId="loyalty-program-label"
            description="Customers earn points on purchases and redeem them at checkout. Turning it off keeps your tiers and rewards for later."
          >
            <Switch
              id="loyalty-program-enabled"
              aria-labelledby="loyalty-program-label"
              checked={loyalty.checked}
              onCheckedChange={loyalty.onChange}
            />
          </SettingRow>
        )}

        {showRetail && (
          <SettingRow
            title="Include retail items in suggestions"
            titleId="retail-suggestions-label"
            description="Show provisions, cosmetics and other non-drug items when checkout suggests products."
          >
            <Switch
              id="retail-suggestions"
              aria-labelledby="retail-suggestions-label"
              checked={retailSuggestions.checked}
              onCheckedChange={retailSuggestions.onChange}
            />
          </SettingRow>
        )}
      </div>
    </div>
  );
}

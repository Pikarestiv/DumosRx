"use client";

import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useStore, type StoreProfile } from "@/lib/context/store-context";
import { SettingRow, SettingsCard } from "@/components/settings/shared/settings-card";
import { SavedPill, useSavedFlash } from "@/components/settings/shared/settings-controls";

interface AlertSettingsProps {
  lowStockAlert: boolean;
  setLowStockAlert: (val: boolean) => void;
  expiryAlert: boolean;
  setExpiryAlert: (val: boolean) => void;
  expiryDays: string;
  setExpiryDays: (val: string) => void;
}

export const DEFAULT_EXPIRY_DAYS = 90;
const MAX_EXPIRY_DAYS = 3650;

export function parseExpiryDays(value: string): number | null {
  if (!/^\d+$/.test(value.trim())) return null;
  const days = Number(value);
  return days >= 1 && days <= MAX_EXPIRY_DAYS ? days : null;
}

export function AlertSettings({
  lowStockAlert,
  setLowStockAlert,
  expiryAlert,
  setExpiryAlert,
  expiryDays,
  setExpiryDays,
}: AlertSettingsProps) {
  const { storeProfile, updateStoreProfile } = useStore();
  const { showSaved, flashSaved } = useSavedFlash();
  const savedDays = storeProfile?.expiry_warning_days ?? DEFAULT_EXPIRY_DAYS;

  const save = (data: Partial<StoreProfile>) => {
    void updateStoreProfile(data);
    flashSaved();
  };

  const commitDays = () => {
    const days = parseExpiryDays(expiryDays);
    if (days === null) {
      setExpiryDays(String(savedDays));
      return;
    }
    setExpiryDays(String(days));
    if (days !== savedDays) save({ expiry_warning_days: days });
  };

  return (
    <SettingsCard
      title="Warnings"
      description="Changes save as soon as you make them. Reorder levels are set on each product."
      action={<SavedPill show={showSaved} />}
    >
      <SettingRow title="Low stock warning" titleId="low-stock-label" description="Warn when a product falls to its reorder level.">
        <Switch
          aria-labelledby="low-stock-label"
          checked={lowStockAlert}
          onCheckedChange={(checked) => {
            setLowStockAlert(checked);
            save({ low_stock_warning: checked ? 1 : 0 });
          }}
        />
      </SettingRow>
      <SettingRow title="Expiry warning" titleId="expiry-label" description="Warn before a batch reaches its expiry date.">
        <Switch
          aria-labelledby="expiry-label"
          checked={expiryAlert}
          onCheckedChange={(checked) => {
            setExpiryAlert(checked);
            save({ expiry_warning: checked ? 1 : 0 });
          }}
        />
      </SettingRow>
      {expiryAlert && (
        <SettingRow nested title="Warn before expiry" titleId="expiry-days-label" description="Saves when you leave the box.">
          <div className="flex items-center gap-2">
            <Input
              aria-labelledby="expiry-days-label"
              type="number"
              inputMode="numeric"
              min={1}
              max={MAX_EXPIRY_DAYS}
              value={expiryDays}
              onChange={(event) => setExpiryDays(event.target.value)}
              onBlur={commitDays}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
              }}
              className="w-24 text-right"
            />
            <span className="text-sm text-muted-foreground">days</span>
          </div>
        </SettingRow>
      )}
    </SettingsCard>
  );
}

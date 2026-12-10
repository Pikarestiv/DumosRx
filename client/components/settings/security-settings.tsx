"use client";

import { useEffect, useState } from "react";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SettingRow, SettingsCard } from "@/components/settings/shared/settings-card";
import { SavedPill, useSavedFlash } from "@/components/settings/shared/settings-controls";
import { useAutoLockStore } from "@/lib/hooks/use-auto-lock";
import { useFeatureGate } from "@/lib/hooks/use-feature-gate";
import { useAuth } from "@/lib/context/auth-context";
import { updateUserAutoLockDuration } from "@/lib/db/queries/auth";

const AUTO_LOCK_OPTIONS = [
  { value: 1, label: "After 1 minute" },
  { value: 5, label: "After 5 minutes" },
  { value: 15, label: "After 15 minutes" },
  { value: 30, label: "After 30 minutes" },
  { value: 0, label: "Never" },
] as const;

const PIN_FIELDS = [
  { id: "current-pin", label: "Current PIN", key: "current" },
  { id: "new-pin", label: "New PIN", key: "new" },
  { id: "confirm-pin", label: "Confirm new PIN", key: "confirm" },
] as const;

interface SecuritySettingsProps {
  currentPin: string;
  setCurrentPin: (val: string) => void;
  newPin: string;
  setNewPin: (val: string) => void;
  confirmPin: string;
  setConfirmPin: (val: string) => void;
  handleUpdateSecurity: () => Promise<boolean | void> | void;
}

export function SecuritySettings(props: SecuritySettingsProps) {
  const [isEditingPin, setIsEditingPin] = useState(false);
  const duration = useAutoLockStore((s) => s.duration);
  const setDuration = useAutoLockStore((s) => s.setDuration);
  const { canAutoLock, withRestriction, getUpgradeMessage } = useFeatureGate();
  const { user } = useAuth();
  const { showSaved, flashSaved } = useSavedFlash();
  const pins = {
    current: [props.currentPin, props.setCurrentPin],
    new: [props.newPin, props.setNewPin],
    confirm: [props.confirmPin, props.setConfirmPin],
  } as const;

  const setAccountDuration = (val: number) => {
    setDuration(val);
    if (user?.id) {
      void updateUserAutoLockDuration(user.id, val).catch((e) => {
        console.error("Failed to save auto-lock duration to account", e);
      });
    }
  };

  useEffect(() => {
    if (!AUTO_LOCK_OPTIONS.some((opt) => opt.value === duration)) {
      setAccountDuration(5);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duration]);

  const savePin = async () => {
    if (await props.handleUpdateSecurity()) setIsEditingPin(false);
  };

  return (
    <SettingsCard title="Sign-in" action={<SavedPill show={showSaved} />}>
      <SettingRow title="PIN" description="The 4-digit PIN that unlocks DumosRx on any device.">
        {!isEditingPin && (
          <Button variant="outline" onClick={() => setIsEditingPin(true)}>
            Change PIN
          </Button>
        )}
      </SettingRow>
      {isEditingPin && (
        <div className="space-y-4 border-l-2 border-primary px-5 py-4 sm:px-6">
          <div className="grid gap-4 sm:grid-cols-3">
            {PIN_FIELDS.map((field) => (
              <div key={field.id} className="grid gap-2">
                <Label htmlFor={field.id}>{field.label}</Label>
                <Input
                  id={field.id}
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  value={pins[field.key][0]}
                  onChange={(e) => pins[field.key][1](e.target.value.replace(/\D/g, ""))}
                />
              </div>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setIsEditingPin(false)}>Cancel</Button>
            <Button onClick={() => void savePin()}>Save changes</Button>
          </div>
        </div>
      )}
      <SettingRow
        title={
          <span className="inline-flex items-center gap-1.5">
            Auto-lock
            {!canAutoLock && <Lock className="h-3.5 w-3.5 text-muted-foreground" />}
          </span>
        }
        titleId="auto-lock-label"
        description={
          canAutoLock
            ? "Lock the screen after this long with no activity."
            : getUpgradeMessage("auto_lock", "Auto-lock requires a plan upgrade.")
        }
      >
        <Select
          value={duration.toString()}
          onValueChange={withRestriction(
            (val: string) => {
              setAccountDuration(Number(val));
              flashSaved();
            },
            { featureAllowed: canAutoLock, featureKey: "auto_lock" },
          )}
        >
          <SelectTrigger className="w-48" aria-labelledby="auto-lock-label">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {AUTO_LOCK_OPTIONS.map((opt) => (
              <SelectItem key={opt.value} value={opt.value.toString()}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingRow>
    </SettingsCard>
  );
}

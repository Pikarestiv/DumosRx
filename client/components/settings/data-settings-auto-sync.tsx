import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SettingRow } from "@/components/settings/shared/settings-card";
import { ScopeChip } from "@/components/settings/shared/settings-controls";

interface DataSettingsAutoSyncProps {
  canCloudSync: boolean;
  minimumSyncIntervalMinutes: number;
  autoSyncEnabled: boolean;
  setAutoSyncEnabled: (val: boolean) => void;
  autoSyncInterval: string;
  setAutoSyncInterval: (val: string) => void;
  saveAutoSync: (enabled: boolean, interval: string) => void;
}

const INTERVALS = [
  { value: "0", label: "As soon as something changes" },
  { value: "5", label: "Every 5 minutes" },
  { value: "15", label: "Every 15 minutes" },
  { value: "30", label: "Every 30 minutes" },
  { value: "60", label: "Every hour" },
  { value: "360", label: "Every 6 hours" },
];

export function DataSettingsAutoSync({
  canCloudSync,
  minimumSyncIntervalMinutes,
  autoSyncEnabled,
  setAutoSyncEnabled,
  autoSyncInterval,
  setAutoSyncInterval,
  saveAutoSync,
}: DataSettingsAutoSyncProps) {
  const options = INTERVALS.filter((o) => o.value === "360" || Number(o.value) >= minimumSyncIntervalMinutes);

  return (
    <>
      <SettingRow
        title="Sync automatically"
        titleId="auto-sync-label"
        muted={!canCloudSync}
        badge={<ScopeChip scope="branch" />}
        description={
          canCloudSync
            ? "Send and receive changes in the background whenever you're online."
            : "Your plan doesn't include cloud sync."
        }
      >
        <Switch
          aria-labelledby="auto-sync-label"
          disabled={!canCloudSync}
          checked={canCloudSync && autoSyncEnabled}
          onCheckedChange={(checked) => {
            setAutoSyncEnabled(checked);
            saveAutoSync(checked, autoSyncInterval);
          }}
        />
      </SettingRow>
      {canCloudSync && autoSyncEnabled && (
        <SettingRow nested title="How often" titleId="auto-sync-interval-label">
          <Select
            value={autoSyncInterval}
            onValueChange={(value) => {
              setAutoSyncInterval(value);
              saveAutoSync(true, value);
            }}
          >
            <SelectTrigger className="w-[220px]" aria-labelledby="auto-sync-interval-label">
              <SelectValue placeholder="Choose how often" />
            </SelectTrigger>
            <SelectContent>
              {options.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingRow>
      )}
    </>
  );
}

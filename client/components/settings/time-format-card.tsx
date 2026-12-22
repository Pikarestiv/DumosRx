import { Switch } from "@/components/ui/switch";
import { SettingRow, SettingsCard } from "@/components/settings/shared/settings-card";
import { ScopeChip, SegmentedControl } from "@/components/settings/shared/settings-controls";
import { useTimeFormatPreference, type TimeFormat } from "@/lib/store/use-time-format-preference";

export function TimeFormatCard() {
  const { timeFormat, showClockSeconds, setTimeFormat, setShowClockSeconds } = useTimeFormatPreference();

  return (
    <SettingsCard title="Time" chip={<ScopeChip scope="device" />}>
      <SettingRow title="Time format" description="How times show across the app, for example 01:43 PM or 13:43.">
        <SegmentedControl<TimeFormat>
          ariaLabel="Time format"
          value={timeFormat}
          onChange={setTimeFormat}
          options={[
            { value: "12h", label: "12-hour" },
            { value: "24h", label: "24-hour" },
          ]}
        />
      </SettingRow>
      <SettingRow title="Show seconds in the header clock" titleId="clock-seconds-label">
        <Switch aria-labelledby="clock-seconds-label" checked={showClockSeconds} onCheckedChange={setShowClockSeconds} />
      </SettingRow>
    </SettingsCard>
  );
}

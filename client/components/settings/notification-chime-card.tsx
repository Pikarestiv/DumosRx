import { Switch } from "@/components/ui/switch";
import { SettingRow, SettingsCard } from "@/components/settings/shared/settings-card";
import { ScopeChip } from "@/components/settings/shared/settings-controls";
import { useNotificationChime } from "@/lib/store/use-notification-chime";

export function NotificationChimeCard() {
  const { chimeEnabled, setChimeEnabled } = useNotificationChime();

  return (
    <SettingsCard title="Notifications" chip={<ScopeChip scope="device" />}>
      <SettingRow
        title="Chime for new notifications"
        titleId="notification-chime-label"
        description="Plays once on this till when an online order arrives or a new notification reaches the bell. Popups, badges and the bell still show when it's off."
      >
        <Switch aria-labelledby="notification-chime-label" checked={chimeEnabled} onCheckedChange={setChimeEnabled} />
      </SettingRow>
    </SettingsCard>
  );
}

import { Switch } from "@/components/ui/switch";
import { useSidebarPeekPreference } from "@/lib/hooks/use-sidebar-peek-preference";
import { SettingRow, SettingsCard } from "@/components/settings/shared/settings-card";

export function SidebarPreferencesCard() {
  const { peekEnabled, setPeekEnabled } = useSidebarPeekPreference();

  return (
    <SettingsCard title="Sidebar">
      <SettingRow
        title="Expand on hover when collapsed"
        titleId="sidebar-peek-label"
        description="Only works with a mouse or trackpad."
      >
        <Switch id="sidebar-peek" aria-labelledby="sidebar-peek-label" checked={peekEnabled} onCheckedChange={setPeekEnabled} />
      </SettingRow>
    </SettingsCard>
  );
}

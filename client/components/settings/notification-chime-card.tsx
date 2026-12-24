import { Switch } from "@/components/ui/switch";
import { SettingRow, SettingsCard } from "@/components/settings/shared/settings-card";
import { ScopeChip } from "@/components/settings/shared/settings-controls";
import { useOnlineOrderChime } from "@/lib/store/use-online-order-chime";

export function OnlineOrderChimeCard() {
  const { chimeEnabled, setChimeEnabled } = useOnlineOrderChime();

  return (
    <SettingsCard title="Online orders" chip={<ScopeChip scope="device" />}>
      <SettingRow
        title="Chime when an online order arrives"
        titleId="online-order-chime-label"
        description="Plays once per new order on this till. A popup and the badge on POS still show when it's off."
      >
        <Switch aria-labelledby="online-order-chime-label" checked={chimeEnabled} onCheckedChange={setChimeEnabled} />
      </SettingRow>
    </SettingsCard>
  );
}

import { AppearanceSettings } from "@/components/settings/appearance-settings";
import type { SettingsState } from "@/hooks/use-settings";

export function AppearancePanel(s: SettingsState) {
  return <AppearanceSettings theme={s.theme} setTheme={s.setTheme} activeTheme={s.activeTheme} setAppTheme={s.setAppTheme} />;
}

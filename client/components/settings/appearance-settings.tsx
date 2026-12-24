"use client";

import { Theme } from "@/components/theme-provider";
import { ThemeAppearanceCard } from "./theme-appearance-card";
import { SidebarPreferencesCard } from "./sidebar-preferences-card";
import { TimeFormatCard } from "./time-format-card";
import { NotificationChimeCard } from "./notification-chime-card";

interface AppearanceSettingsProps {
  theme: string | undefined;
  setTheme: (theme: Theme) => void;
  activeTheme: string;
  setAppTheme: (theme: string) => void;
}

export function AppearanceSettings({ theme, setTheme, activeTheme, setAppTheme }: AppearanceSettingsProps) {
  return (
    <div className="space-y-6">
      <ThemeAppearanceCard theme={theme} setTheme={setTheme} activeTheme={activeTheme} setAppTheme={setAppTheme} />
      <TimeFormatCard />
      <NotificationChimeCard />
      <SidebarPreferencesCard />
    </div>
  );
}

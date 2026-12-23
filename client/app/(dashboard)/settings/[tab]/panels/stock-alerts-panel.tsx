import { AlertSettings } from "@/components/settings/alert-settings";
import { DeviceAlertEmailCard } from "@/components/settings/device-alert-email-card";
import type { SettingsState } from "@/hooks/use-settings";

export function StockAlertsPanel(s: SettingsState) {
  return (
    <div className="space-y-6">
      <AlertSettings
        lowStockAlert={s.lowStockAlert}
        setLowStockAlert={s.setLowStockAlert}
        expiryAlert={s.expiryAlert}
        setExpiryAlert={s.setExpiryAlert}
        expiryDays={s.expiryDays}
        setExpiryDays={s.setExpiryDays}
      />
      <DeviceAlertEmailCard />
    </div>
  );
}

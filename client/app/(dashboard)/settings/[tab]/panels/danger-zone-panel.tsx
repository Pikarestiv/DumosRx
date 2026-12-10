import { DeviceDangerZone } from "@/components/settings/danger-zone/device-danger-zone";
import { CloudDangerZone } from "@/components/settings/danger-zone/cloud-danger-zone";
import type { SettingsState } from "@/hooks/use-settings";

export function DangerZonePanel(s: SettingsState) {
  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        Device actions only affect this device. Cloud actions affect every
        device on your account.
      </p>
      <DeviceDangerZone
        isCloudLinked={s.isCloudLinked}
        handleResetDatabase={() => void s.handleResetDatabase()}
      />
      <CloudDangerZone />
    </div>
  );
}

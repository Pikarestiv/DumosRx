import { SettingRow, SettingsCard } from "@/components/settings/shared/settings-card";
import { SavedPill, SegmentedControl, useSavedFlash } from "@/components/settings/shared/settings-controls";
import { useStore } from "@/lib/context/store-context";

type Choice = "owner" | "owner_and_managers" | "off";

// Who is emailed when a device is recorded as sold twice (device-tracking design 6.11); the in-app alert always shows.
export function DeviceAlertEmailCard() {
  const { storeProfile, updateStoreProfile } = useStore();
  const { showSaved, flashSaved } = useSavedFlash();
  const value: Choice = storeProfile?.device_alert_emails ?? "owner";

  return (
    <SettingsCard title="Device alerts" action={<SavedPill show={showSaved} />}>
      <SettingRow title="Email when a device is sold twice" description="Two offline tills can record the same IMEI or serial as sold. The owner and managers always see it in the app; this sets who also gets an email.">
        <SegmentedControl<Choice>
          ariaLabel="Device alert emails"
          value={value}
          onChange={(next) => {
            void updateStoreProfile({ device_alert_emails: next === "owner" ? null : next });
            flashSaved();
          }}
          options={[
            { value: "owner", label: "Owner" },
            { value: "owner_and_managers", label: "Owner and managers" },
            { value: "off", label: "Off" },
          ]}
        />
      </SettingRow>
    </SettingsCard>
  );
}

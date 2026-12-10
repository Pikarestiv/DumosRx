"use client";

import Link from "next/link";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SettingRow, SettingsCard } from "@/components/settings/shared/settings-card";
import { SavedPill, ScopeChip, SegmentedControl, useSavedFlash } from "@/components/settings/shared/settings-controls";
import { useFeatureGate } from "@/lib/hooks/use-feature-gate";
import { useStore, type StoreProfile } from "@/lib/context/store-context";
import type { ReceiptPaperSize } from "@/lib/hooks/use-receipt-paper-size";
import type { SettingsState } from "@/hooks/use-settings";

type LogoPosition = "above" | "beside";

export function WhatsPrintedCard({ s }: { s: SettingsState }) {
  const { updateStoreProfile } = useStore();
  const { canCustomizeTheme, canRemoveBranding, withRestriction } = useFeatureGate();
  const { showSaved, flashSaved } = useSavedFlash();

  const save = (data: Partial<StoreProfile>, apply: () => void) => {
    apply();
    void updateStoreProfile(data);
    flashSaved();
  };

  const logoOn = s.showLogo && canCustomizeTheme;
  const poweredByShown = !(s.hidePoweredBy && canRemoveBranding);

  const rows: { id: string; title: string; description: string; checked: boolean; onChange: (checked: boolean) => void }[] = [
    {
      id: "receipt-phone",
      title: "Branch phone number",
      description: "From Business info.",
      checked: s.showPhone,
      onChange: (checked) => save({ show_phone_on_receipt: checked ? 1 : 0 }, () => s.setShowPhone(checked)),
    },
    {
      id: "receipt-address",
      title: "Branch address",
      description: "From Business info.",
      checked: s.showAddress,
      onChange: (checked) => save({ show_address_on_receipt: checked ? 1 : 0 }, () => s.setShowAddress(checked)),
    },
    {
      id: "receipt-barcode",
      title: "Barcode",
      description: "A scannable code at the foot of the receipt.",
      checked: s.showBarcode,
      onChange: (checked) => save({ show_barcode_on_receipt: checked ? 1 : 0 }, () => s.setShowBarcode(checked)),
    },
  ];

  return (
    <SettingsCard
      title="What's printed"
      description="Changes save instantly and show in the preview."
      action={<SavedPill show={showSaved} />}
    >
      <SettingRow
        title="Logo"
        titleId="receipt-logo-label"
        description={
          s.localLogo ? (
            "Your business logo, from Business info."
          ) : (
            <>
              No logo yet.{" "}
              <Link href="/settings/business-info#business-logo" className="font-medium text-primary hover:underline">
                Add one in Business info →
              </Link>
            </>
          )
        }
      >
        <Switch
          aria-labelledby="receipt-logo-label"
          checked={logoOn}
          onCheckedChange={(checked) =>
            withRestriction(() => save({ show_logo_on_receipt: checked ? 1 : 0 }, () => s.setShowLogo(checked)), {
              featureAllowed: !checked || canCustomizeTheme,
              featureKey: "custom_branding",
            })()
          }
        />
      </SettingRow>
      {logoOn && (
        <SettingRow nested title="Logo position">
          <SegmentedControl<LogoPosition>
            ariaLabel="Logo position"
            value={s.logoPosition}
            onChange={(position) => save({ receipt_logo_position: position }, () => s.setLogoPosition(position))}
            options={[
              { value: "above", label: "Above name" },
              { value: "beside", label: "Beside name" },
            ]}
          />
        </SettingRow>
      )}
      {rows.map((row) => (
        <SettingRow key={row.id} title={row.title} titleId={`${row.id}-label`} description={row.description}>
          <Switch aria-labelledby={`${row.id}-label`} checked={row.checked} onCheckedChange={row.onChange} />
        </SettingRow>
      ))}
      <SettingRow
        title="Powered by DumosRx"
        titleId="receipt-powered-by-label"
        description={canRemoveBranding ? "A small line at the very bottom." : "A small line at the very bottom. Your plan keeps it on."}
      >
        <Switch
          aria-labelledby="receipt-powered-by-label"
          checked={poweredByShown}
          disabled={!canRemoveBranding}
          onCheckedChange={(shown) =>
            withRestriction(() => save({ hide_powered_by: shown ? 0 : 1 }, () => s.setHidePoweredBy(!shown)), {
              featureAllowed: canRemoveBranding,
              featureKey: "remove_branding",
            })()
          }
        />
      </SettingRow>
    </SettingsCard>
  );
}

export function PaperWidthCard({ paperSize, setPaperSize }: { paperSize: ReceiptPaperSize; setPaperSize: (size: ReceiptPaperSize) => void }) {
  return (
    <SettingsCard>
      <SettingRow
        title="Paper width"
        titleId="paper-width-label"
        badge={<ScopeChip scope="device" />}
        description="Match the roll in the printer connected to this device."
      >
        <Select value={paperSize} onValueChange={(value) => setPaperSize(value as ReceiptPaperSize)}>
          <SelectTrigger className="w-[180px]" aria-labelledby="paper-width-label">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="thermal">80 mm roll</SelectItem>
            <SelectItem value="a4">A4 paper</SelectItem>
          </SelectContent>
        </Select>
      </SettingRow>
    </SettingsCard>
  );
}

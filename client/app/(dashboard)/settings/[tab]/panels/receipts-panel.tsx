"use client";

import { ReceiptTextSection } from "@/components/settings/store/receipt-text-section";
import { PaperWidthCard, WhatsPrintedCard } from "@/components/settings/store/receipt-customization-card";
import { ReceiptPreview } from "@/components/settings/store/receipt-preview";
import { useFeatureGate } from "@/lib/hooks/use-feature-gate";
import { useReceiptPaperSize } from "@/lib/hooks/use-receipt-paper-size";
import type { SettingsState } from "@/hooks/use-settings";

export function ReceiptsPanel(s: SettingsState) {
  const { canCustomizeTheme, canRemoveBranding } = useFeatureGate();
  const { paperSize, setPaperSize } = useReceiptPaperSize();

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="min-w-0 space-y-6">
        <ReceiptTextSection
          value={{ tagline: s.localReceiptTagline, footer1: s.localReceiptHeader, footer2: s.localReceiptFooter }}
          onSaved={(text) => {
            s.setLocalReceiptTagline(text.tagline);
            s.setLocalReceiptHeader(text.footer1);
            s.setLocalReceiptFooter(text.footer2);
          }}
        />
        <WhatsPrintedCard s={s} />
        <PaperWidthCard paperSize={paperSize} setPaperSize={setPaperSize} />
      </div>
      <aside aria-label="Receipt preview" className="lg:sticky lg:top-0 lg:self-start">
        <ReceiptPreview
          localName={s.localName}
          localAddress={s.localAddress}
          localPhone={s.localPhone}
          localLogo={s.localLogo}
          localReceiptHeader={s.localReceiptHeader}
          localReceiptFooter={s.localReceiptFooter}
          localReceiptTagline={s.localReceiptTagline}
          showLogo={s.showLogo && canCustomizeTheme}
          logoPosition={s.logoPosition}
          showPhone={s.showPhone}
          showAddress={s.showAddress}
          showBarcode={s.showBarcode}
          hidePoweredBy={s.hidePoweredBy && canRemoveBranding}
          paperSize={paperSize}
        />
      </aside>
    </div>
  );
}

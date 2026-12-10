import { CheckoutRulesCard } from "@/components/settings/store/checkout-rules-card";
import type { SettingsState } from "@/hooks/use-settings";

export function CheckoutPanel(s: SettingsState) {
  return (
    <CheckoutRulesCard
      requireSaleNotes={s.requireSaleNotes}
      setRequireSaleNotes={s.setRequireSaleNotes}
      displayStockLevels={s.displayStockLevels}
      setDisplayStockLevels={s.setDisplayStockLevels}
      uppercaseDisplayEnabled={s.uppercaseDisplayEnabled}
      setUppercaseDisplayEnabled={s.setUppercaseDisplayEnabled}
    />
  );
}

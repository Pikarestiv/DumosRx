"use client";

import type { usePOSSystem } from "@/lib/hooks/use-pos-system";
import { POSCustomerSelector } from "../pos-customer-selector";
import { POSScanMode } from "./pos-scan-mode";

export function POSScanModeHost({ pos }: { pos: ReturnType<typeof usePOSSystem> }) {
  return (
    <POSScanMode
      onClose={() => pos.setIsMobileScannerOpen(false)}
      onCheckout={() => {
        pos.setIsMobileScannerOpen(false);
        pos.withRestriction(() => pos.setShowPaymentDialog(true))();
      }}
      storeName={pos.storeProfile?.name ?? ""}
      currencyCode={pos.storeProfile?.currency}
      products={pos.products}
      cart={pos.cart}
      subtotal={pos.subtotal}
      discount={pos.calculatedDiscount}
      total={pos.total}
      canSellWithoutStock={pos.canSellWithoutStock}
      isLocked={pos.isPrescriptionLocked}
      paused={pos.disambiguationProducts !== null || pos.spotSourceProduct !== null || pos.addonPickerTarget !== null}
      handleAddToCart={pos.handleAddToCart}
      updateQuantity={pos.updateQuantity}
      removeFromCart={pos.removeFromCart}
      onMultipleMatches={(matches, code) => {
        pos.setDisambiguationProducts(matches);
        pos.setDisambiguationBarcode(code);
      }}
      customerSlot={
        <POSCustomerSelector
          selectedCustomer={pos.selectedCustomer}
          customers={pos.customers}
          loadingCustomers={pos.loadingCustomers}
          onSelectCustomer={pos.setSelectedCustomer}
          cartLength={pos.cart.length}
        />
      }
    />
  );
}

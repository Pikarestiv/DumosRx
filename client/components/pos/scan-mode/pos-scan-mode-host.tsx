"use client";

import { useState } from "react";
import type { usePOSSystem } from "@/lib/hooks/use-pos-system";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { AddProductDialog } from "@/components/products/add-product-dialog";
import { useAddProduct } from "@/components/products/use-add-product";
import { POSCustomerSelector } from "../pos-customer-selector";
import { POSScanMode } from "./pos-scan-mode";

export function POSScanModeHost({ pos }: { pos: ReturnType<typeof usePOSSystem> }) {
  const canManageProducts = useHasPermission("manage_products");
  const [newProductCode, setNewProductCode] = useState<string | null>(null);
  const { handleAddProduct, isSaving } = useAddProduct({
    refetch: () => void pos.refetchProducts(),
    setShowAddDialog: (open) => !open && setNewProductCode(null),
  });
  const close = () => pos.setIsMobileScannerOpen(false);

  return (
    <>
      <POSScanMode
        onClose={close}
        onCheckout={() => {
          close();
          pos.withRestriction(() => pos.setShowPaymentDialog(true))();
        }}
        storeName={pos.storeProfile?.name ?? ""}
        currencyCode={pos.storeProfile?.currency}
        products={pos.products}
        cart={pos.cart}
        discount={pos.discount}
        discountType={pos.discountType}
        setDiscount={pos.setDiscount}
        setDiscountType={pos.setDiscountType}
        total={pos.total}
        canSellWithoutStock={pos.canSellWithoutStock}
        isLocked={pos.isPrescriptionLocked}
        paused={
          pos.spotSourceProduct !== null ||
          pos.addonPickerTarget !== null ||
          newProductCode !== null ||
          pos.showPaymentDialog ||
          pos.showReceiptDialog
        }
        handleAddToCart={pos.handleAddToCart}
        updateQuantity={pos.updateQuantity}
        removeFromCart={pos.removeFromCart}
        canManageProducts={canManageProducts}
        onSearchProducts={() => {
          close();
          pos.handleTabChange("products");
          setTimeout(() => pos.searchInputRef.current?.focus(), 0);
        }}
        onNewProduct={setNewProductCode}
        customerSlot={
          <POSCustomerSelector
            selectedCustomer={pos.selectedCustomer}
            customers={pos.customers}
            loadingCustomers={pos.loadingCustomers}
            onSelectCustomer={pos.setSelectedCustomer}
            cartLength={pos.cart.length}
            showHeader={false}
          />
        }
      />
      {canManageProducts && (
        <AddProductDialog
          open={newProductCode !== null}
          onOpenChange={(open) => !open && setNewProductCode(null)}
          onAddProduct={handleAddProduct}
          initialData={newProductCode ? { barcode: newProductCode } : undefined}
          hideAddAnother
          isSubmitting={isSaving}
        />
      )}
    </>
  );
}

import React from "react";
import { CameraScannerDialog } from "./camera-scanner-dialog";
import { POSPaymentDialog } from "./pos-payment-dialog";
import { POSReceiptDialog } from "./pos-receipt-dialog";
import { ReturnDialog } from "./return-dialog";
import { HeldTransactionsDialog } from "./held-transactions-dialog";
import { PosAddonPickerDialog } from "./pos-addon-picker-dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Customer } from "@/lib/hooks/use-pos-data";
import type { ResolvedProductAddon } from "@/lib/db/queries/product-addons";
import type { Product, SelectedAddonInput } from "@/lib/hooks/use-pos-cart";
import type { ReceiptTransaction } from "./receipt-view";
import type { PaymentAccount } from "@/lib/types/payment-account";
import type { SaleWithDetails } from "@/lib/types/sale";
import type { HeldTransaction } from "@/lib/db/queries/sales";
import { toast } from "sonner";

type PaymentMethod = "cash" | "card" | "transfer" | "credit" | "mixed";
type PaymentSplit = { method: string; amount: number; accountId?: string };

interface POSDialogsProps {
  isMobileScannerOpen: boolean;
  setIsMobileScannerOpen: (open: boolean) => void;
  handleScanSuccess: (scannedBarcode: string) => void;
  showPaymentDialog: boolean;
  setShowPaymentDialog: (show: boolean) => void;
  total: number;
  paymentMethod: PaymentMethod;
  setPaymentMethod: (method: PaymentMethod) => void;
  amountPaid: string;
  setAmountPaid: (amount: string) => void;
  selectedAccountId: string;
  setSelectedAccountId: (id: string) => void;
  paymentSplits: PaymentSplit[];
  setPaymentSplits: (splits: PaymentSplit[]) => void;
  saleNote: string;
  setSaleNote: (note: string) => void;
  processingPayment: boolean;
  handlePayment: () => void;
  selectedCustomer: Customer | null;
  currencyCode?: string;
  requirePaymentAccount: boolean;
  requireSaleNotes: boolean;
  enabledPaymentMethods: string[];
  paymentAccounts: PaymentAccount[];
  showReceiptDialog: boolean;
  setShowReceiptDialog: (show: boolean) => void;
  completedTransaction: ReceiptTransaction | null;
  showReturnDialog: boolean;
  setShowReturnDialog: (show: boolean) => void;
  saleToReturn: SaleWithDetails | null;
  refetchProducts: () => void;
  refetchSales: () => void;
  showHeldDialog: boolean;
  setShowHeldDialog: (show: boolean) => void;
  handleRecallTransaction: (transaction: HeldTransaction) => void;
  showClearCartDialog: boolean;
  setShowClearCartDialog: (show: boolean) => void;
  clearCart: () => void;
  cartLength: number;
  addonPickerTarget?: { product: Product; addons: ResolvedProductAddon[] } | null;
  setAddonPickerTarget?: (target: { product: Product; addons: ResolvedProductAddon[] } | null) => void;
  handleAddonPickerConfirm?: (selectedAddons: SelectedAddonInput[], parentQuantity: number) => void;
  catalogProducts?: Product[];
  canSellWithoutStock?: boolean;
}

export function POSDialogs({
  isMobileScannerOpen,
  setIsMobileScannerOpen,
  handleScanSuccess,
  showPaymentDialog,
  setShowPaymentDialog,
  total,
  paymentMethod,
  setPaymentMethod,
  amountPaid,
  setAmountPaid,
  selectedAccountId,
  setSelectedAccountId,
  paymentSplits,
  setPaymentSplits,
  saleNote,
  setSaleNote,
  processingPayment,
  handlePayment,
  selectedCustomer,
  currencyCode,
  requirePaymentAccount,
  requireSaleNotes,
  enabledPaymentMethods,
  paymentAccounts,
  showReceiptDialog,
  setShowReceiptDialog,
  completedTransaction,
  showReturnDialog,
  setShowReturnDialog,
  saleToReturn,
  refetchProducts,
  refetchSales,
  showHeldDialog,
  setShowHeldDialog,
  handleRecallTransaction,
  showClearCartDialog,
  setShowClearCartDialog,
  clearCart,
  cartLength,
  addonPickerTarget = null,
  setAddonPickerTarget,
  handleAddonPickerConfirm,
  catalogProducts = [],
  canSellWithoutStock = false,
}: POSDialogsProps) {
  // Recalling a held sale replaces whatever is in the cart.
  // Rationale: docs/CLIENT_COMMENTS.md#line-components-pos-pos-dialogs-tsx-L101
  const [pendingRecall, setPendingRecall] =
    React.useState<HeldTransaction | null>(null);

  const requestRecall = (transaction: HeldTransaction) => {
    if (cartLength > 0) {
      setPendingRecall(transaction);
      return;
    }
    handleRecallTransaction(transaction);
  };

  return (
    <>
      <CameraScannerDialog
        isOpen={isMobileScannerOpen}
        onClose={() => setIsMobileScannerOpen(false)}
        onScanSuccess={handleScanSuccess}
      />
      <POSPaymentDialog
        showPaymentDialog={showPaymentDialog}
        setShowPaymentDialog={setShowPaymentDialog}
        total={total}
        paymentMethod={paymentMethod}
        setPaymentMethod={setPaymentMethod}
        amountPaid={amountPaid}
        setAmountPaid={setAmountPaid}
        selectedAccountId={selectedAccountId}
        setSelectedAccountId={setSelectedAccountId}
        paymentSplits={paymentSplits}
        setPaymentSplits={setPaymentSplits}
        saleNote={saleNote}
        setSaleNote={setSaleNote}
        processingPayment={processingPayment}
        handlePayment={handlePayment}
        selectedCustomer={selectedCustomer}
        currencyCode={currencyCode}
        requirePaymentAccount={requirePaymentAccount}
        requireSaleNotes={requireSaleNotes}
        enabledPaymentMethods={enabledPaymentMethods}
        paymentAccounts={paymentAccounts}
      />
      <POSReceiptDialog
        showReceiptDialog={showReceiptDialog}
        setShowReceiptDialog={setShowReceiptDialog}
        completedTransaction={completedTransaction}
      />
      <ReturnDialog
        open={showReturnDialog}
        onOpenChange={setShowReturnDialog}
        sale={saleToReturn}
        onSuccess={() => {
          refetchProducts();
          refetchSales();
          toast.success("Stock Batch updated after return");
        }}
        currencyCode={currencyCode}
      />
      <HeldTransactionsDialog
        isOpen={showHeldDialog}
        onClose={() => setShowHeldDialog(false)}
        onRecall={requestRecall}
      />
      <PosAddonPickerDialog
        open={addonPickerTarget !== null}
        onOpenChange={(nextOpen) => !nextOpen && setAddonPickerTarget?.(null)}
        product={addonPickerTarget?.product ?? null}
        addons={addonPickerTarget?.addons ?? []}
        catalogProducts={catalogProducts}
        currencyCode={currencyCode}
        canSellWithoutStock={canSellWithoutStock}
        onConfirm={(selectedAddons, parentQuantity) =>
          handleAddonPickerConfirm?.(selectedAddons, parentQuantity)
        }
      />
      <ConfirmDialog
        open={pendingRecall !== null}
        onOpenChange={(open) => {
          if (!open) setPendingRecall(null);
        }}
        title="Recall this held sale?"
        description={`Your current cart has ${cartLength} item(s) that will be discarded.`}
        confirmLabel="Recall Sale"
        onConfirm={() => {
          if (pendingRecall) handleRecallTransaction(pendingRecall);
          setPendingRecall(null);
        }}
      />
      <ConfirmDialog
        open={showClearCartDialog}
        onOpenChange={setShowClearCartDialog}
        title="Clear Cart?"
        description="All items in the current cart will be removed. This cannot be undone."
        confirmLabel="Clear Cart"
        onConfirm={() => {
          clearCart();
          setShowClearCartDialog(false);
        }}
      />
    </>
  );
}

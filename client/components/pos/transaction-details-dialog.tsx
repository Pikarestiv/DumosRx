"use client";

import { useState } from "react";
import { formatDateToDDMMYYYY } from "@/lib/utils/date-utils";
import { Button } from "@/components/ui/button";
import { ArrowRight, ChevronDown, Printer, RotateCcw, Wallet } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/lib/context/auth-context";
import { useStore } from "@/lib/context/store-context";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { ResponsiveModal } from "@/components/ui/responsive-modal";
import { ScrollFade } from "@/components/ui/scroll-fade";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getTransactionDetails } from "@/lib/db/queries/sales";
import { getCustomerById } from "@/lib/db/queries/customers";
import { useRecordCustomerPaymentMutation } from "@/lib/hooks/use-customer-mutations";
import { useRedeemResellerCommissionMutation } from "@/lib/hooks/use-redeem-reseller-commission-mutation";
import { queryKeys } from "@/lib/query-keys";
import { usePrintReceipt } from "./use-print-receipt";
import type { ReceiptPaperSize } from "@/lib/hooks/use-receipt-paper-size";
import { RecordPaymentModal } from "@/components/customers/record-payment-modal";
import { toast } from "sonner";
import type { SaleWithDetails } from "@/lib/types/sale";
import { saleToReceiptTransaction } from "./sale-to-receipt-transaction";
import { TransactionSummaryGrid, computeSaleProfit } from "./transaction-summary-grid";
import { TransactionItemsView } from "./transaction-items-view";
import { PriceAdjustmentBadge } from "./price-adjustment-badge";
import { sumPriceAdjustments } from "@/lib/utils/price-adjustment";
import { ResellerMarkupPanel } from "./reseller-markup-panel";
import { TransactionStockReconciliation } from "./transaction-stock-reconciliation";

interface TransactionDetailsDialogProps {
  sale: SaleWithDetails | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currencyCode?: string;
  onReturnClick?: (sale: SaleWithDetails) => void;
  viewHref?: string;
}

export function TransactionDetailsDialog({
  sale,
  open,
  onOpenChange,
  currencyCode,
  onReturnClick,
  viewHref,
}: TransactionDetailsDialogProps) {
  const router = useRouter();
  const { isAdmin, user } = useAuth();
  const { storeType } = useStore();
  const showProfit = user?.role !== "sales_staff";
  // Unconditional top-level const (see pos-cart.tsx's canApplyDiscounts).
  // Rationale: docs/CLIENT_COMMENTS.md#line-components-pos-transaction-details-dialog-tsx-L48
  const canReprintReceipt = useHasPermission("reprint_receipt");
  const { print, portal, paperSize } = usePrintReceipt();
  const altPaperSize: ReceiptPaperSize = paperSize === "a4" ? "thermal" : "a4";
  const altPaperLabel = altPaperSize === "a4" ? "A4" : "Thermal (80mm)";
  const queryClient = useQueryClient();
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const { data: detailsData } = useQuery({
    ...queryKeys.sales.transactionDetails(sale?.id),
    queryFn: () =>
      open && sale?.id ? getTransactionDetails(sale.id, storeType) : Promise.resolve(null),
    enabled: !!(open && sale?.id),
  });
  const { data: paymentCustomer } = useQuery({
    ...queryKeys.customers.byId(sale?.customer_id),
    queryFn: () => getCustomerById(sale?.customer_id ?? ""),
    enabled: showPaymentModal && !!sale?.customer_id,
  });

  const items = detailsData?.items || [];
  const returnsData = detailsData?.returnsData || [];
  const services = detailsData?.services || [];
  const recordPaymentMutation = useRecordCustomerPaymentMutation();
  const redeemMutation = useRedeemResellerCommissionMutation();

  // `sale` is a snapshot the caller captured in its own state (selectedSale etc.) - it's never refetched after a redeem, so…
  // Rationale: docs/CLIENT_COMMENTS.md#line-components-pos-transaction-details-dialog-tsx-L72
  const [redeemOverride, setRedeemOverride] = useState<{
    saleId: string;
    patch: Partial<SaleWithDetails>;
  } | null>(null);
  if (redeemOverride && redeemOverride.saleId !== sale?.id) setRedeemOverride(null);

  if (!sale) return null;

  const effectiveSale = redeemOverride ? { ...sale, ...redeemOverride.patch } : sale;
  const isSaleCashier = !!user?.id && user.id === sale.user_id;

  const handleRedeemCommission = async (
    claimType: "commission" | "store_claim",
  ) => {
    try {
      const patch = await redeemMutation.mutateAsync({
        saleId: sale.id,
        userId: user?.id,
        claimType,
      });
      setRedeemOverride({
        saleId: sale.id,
        patch: {
          ...patch,
          reseller_commission_redeemed_by: patch.reseller_commission_redeemed_by ?? undefined,
        },
      });
    } catch (error) {
      console.error("Failed to redeem reseller commission:", error);
    }
  };

  const hasOutstandingBalance =
    (sale.payment_status === "pending" || sale.payment_status === "partial") &&
    !!sale.customer_id;
  const saleRemaining = Math.max(
    0,
    (sale.total_amount ?? sale.total ?? 0) - (sale.amount_paid || 0),
  );

  const handleRecordPayment = async (
    amount: number,
    paymentMethod: string,
    notes: string,
  ) => {
    if (!sale.customer_id) return;
    await recordPaymentMutation.mutateAsync({
      customerId: sale.customer_id,
      amount,
      paymentMethod,
      notes,
    });
    toast.success("Payment recorded successfully");
    // Derives the key from the factory (with a throwaway .slice to drop the trailing activeStoreId/currentUserId resource() ap…
    // Rationale: docs/CLIENT_COMMENTS.md#line-components-pos-transaction-details-dialog-tsx-L128
    void queryClient.invalidateQueries({
      queryKey: queryKeys.customers.byId(sale.customer_id).queryKey.slice(0, 2),
    });
    setShowPaymentModal(false);
  };

  const totalRefunded = returnsData?.[0]?.total_refunded || 0;

  const profit = computeSaleProfit(sale, items, totalRefunded);

  const cashierName = sale.cashier_name || sale.user_name || sale.cashier;

  const title = "Transaction Details";
  const description = (
    <>
      <span>Reference: {sale.transaction_number}</span>
      <span className="hidden sm:inline"> • </span>
      <span className="block sm:inline mt-1 sm:mt-0 text-muted-foreground/80 sm:text-muted-foreground">
        {formatDateToDDMMYYYY(sale.created_at || "")}{" "}
        {sale.created_at && new Date(sale.created_at).toLocaleTimeString()}
      </span>
      {cashierName && (
        <>
          <span className="hidden sm:inline"> • </span>
          <span className="block sm:inline mt-1 sm:mt-0 text-muted-foreground/80 sm:text-muted-foreground">
            Sold by {cashierName}
          </span>
        </>
      )}
    </>
  );

  const footer = (
    <div className="flex flex-col sm:flex-row justify-end gap-3">
      {hasOutstandingBalance && (
        <Button
          variant="outline"
          onClick={() => setShowPaymentModal(true)}
          className="text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 border-emerald-200 w-full sm:w-auto"
        >
          <Wallet className="w-4 h-4 mr-2" />
          Record Payment
        </Button>
      )}
      {isAdmin && onReturnClick && (
        <Button
          variant="outline"
          onClick={() => {
            onOpenChange(false);
            onReturnClick(sale);
          }}
          className="text-amber-600 hover:text-amber-700 hover:bg-amber-50 border-amber-200 w-full sm:w-auto"
        >
          <RotateCcw className="w-4 h-4 mr-2" />
          Recall / Return
        </Button>
      )}
      {canReprintReceipt && (
        <DropdownMenu>
          <div className="flex w-full sm:w-auto">
            <Button
              onClick={() => print(saleToReceiptTransaction(sale, [...items, ...services]), "receipt")}
              className="flex-1 sm:w-auto rounded-r-none"
            >
              <Printer className="w-4 h-4 mr-2" />
              Print Receipt
            </Button>
            <DropdownMenuTrigger asChild>
              <Button
                aria-label="More print options"
                className="rounded-l-none border-l border-primary-foreground/20 px-2"
              >
                <ChevronDown className="w-4 h-4" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
          </div>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              onClick={() => print(saleToReceiptTransaction(sale, [...items, ...services]), "tax")}
            >
              Print Tax Invoice
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() =>
                print(saleToReceiptTransaction(sale, [...items, ...services]), "receipt", altPaperSize)
              }
            >
              Print Receipt ({altPaperLabel})
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() =>
                print(saleToReceiptTransaction(sale, [...items, ...services]), "tax", altPaperSize)
              }
            >
              Print Tax Invoice ({altPaperLabel})
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {viewHref && (
        <Button
          type="button"
          variant="outline"
          className="w-full sm:w-auto"
          onClick={() => {
            onOpenChange(false);
            router.push(viewHref);
          }}
        >
          View Sale
          <ArrowRight className="w-4 h-4 ml-1.5" />
        </Button>
      )}
    </div>
  );

  const priceAdjustments = sumPriceAdjustments(items);

  const content = (
    <div className="flex flex-col flex-1 min-h-0">
      <ScrollFade containerClassName="flex-1" className="px-4 sm:px-6 pb-4">
        <TransactionSummaryGrid
          sale={sale}
          totalRefunded={totalRefunded}
          profit={profit}
          showProfit={showProfit}
          currencyCode={currencyCode}
        />

        {(priceAdjustments.markup > 0 || priceAdjustments.cut > 0) && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            Against list price:
            <PriceAdjustmentBadge markup={priceAdjustments.markup} cut={priceAdjustments.cut} currencyCode={currencyCode} />
          </div>
        )}

        {!!effectiveSale.is_reseller_sale && (isAdmin || isSaleCashier) && (
          <ResellerMarkupPanel
            sale={effectiveSale}
            currencyCode={currencyCode}
            isRedeeming={redeemMutation.isPending}
            onRedeem={(claimType) => void handleRedeemCommission(claimType)}
          />
        )}

        {detailsData?.stockReconciliation && detailsData.stockReconciliation.originallyOwed > 0 && (
          <TransactionStockReconciliation
            reconciliation={detailsData.stockReconciliation}
          />
        )}

        <TransactionItemsView items={items} services={services} currencyCode={currencyCode} />
      </ScrollFade>
    </div>
  );

  return (
    <>
      <ResponsiveModal
        open={open}
        onOpenChange={onOpenChange}
        title={title}
        description={description}
        className="sm:max-w-2xl w-full max-h-[90vh] p-0 gap-0 overflow-hidden flex flex-col"
        headerClassName="px-4 pt-0 pb-2 sm:px-6 sm:pt-6 sm:pb-3 border-b sm:border-b-0 border-border"
        footer={
          <div className="p-4 sm:px-6 sm:py-4 border-t border-border bg-background pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
            {footer}
          </div>
        }
      >
        {content}
      </ResponsiveModal>
      {portal}
      {showPaymentModal && (
        <RecordPaymentModal
          customer={
            paymentCustomer
              ? {
                  id: paymentCustomer.id,
                  name: `${paymentCustomer.first_name} ${paymentCustomer.last_name || ""}`.trim(),
                  outstanding_balance: paymentCustomer.outstanding_balance || 0,
                  firstName: paymentCustomer.first_name || "",
                  lastName: paymentCustomer.last_name || "",
                  email: "",
                  phone: "",
                  address: "",
                  joinDate: "",
                  tier: "",
                  points: 0,
                  totalSpent: 0,
                  lastVisit: "",
                  visitCount: 0,
                  birthday: "",
                  status: "",
                }
              : null
          }
          currencyCode={currencyCode}
          defaultAmount={saleRemaining}
          helperNote="Payments settle this customer's oldest outstanding sale first; if they have older unpaid sales, this payment may not fully clear this one."
          onClose={() => setShowPaymentModal(false)}
          onSubmit={handleRecordPayment}
        />
      )}
    </>
  );
}

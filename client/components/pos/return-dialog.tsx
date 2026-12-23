"use client";

import { Fragment, useState, useMemo } from "react";
import { DialogFooter } from "@/components/ui/dialog";
import { ResponsiveModal } from "@/components/ui/responsive-modal";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { calculateProportionalRefund } from "@/lib/utils/pos-calculations";
import { getMaxReturnable } from "@/lib/utils/returns-calculations";
import { groupParentAndChildLines } from "@/lib/utils/sale-lines-hierarchy";
import { formatCurrency } from "@/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { getSaleById, getTransactionDetails } from "@/lib/db/queries/sales";
import { queryKeys } from "@/lib/query-keys";
import { useProcessReturnMutation } from "@/lib/hooks/use-process-return-mutation";
import { Loader2, RotateCcw } from "lucide-react";
import { useAuth } from "@/lib/context/auth-context";
import { useStore } from "@/lib/context/store-context";
import { ReturnItemRow } from "./return-item-row";
import { ReturnDeviceTicksRow } from "./return-device-ticks";
import { ReturnServiceRow } from "./return-service-row";
import { ReturnConfirmDialog } from "./return-confirm-dialog";
import { useReturnSelection } from "./use-return-selection";
import type { SaleItemDetail, SaleWithDetails } from "@/lib/types/sale";
import { resellerPatchAfterReturn } from "@/lib/utils/reseller-return-adjustment";
import { extractSpotSourcedProductIds, isSpotSourcedSaleLine } from "@/lib/utils/spot-sourcing";

interface ReturnDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sale: SaleWithDetails | null;
  onSuccess: () => void;
  currencyCode?: string;
}

export function ReturnDialog(props: ReturnDialogProps) {
  if (!props.open || !props.sale) return null;
  return <ReturnDialogContent {...props} sale={props.sale} />;
}

function ReturnDialogContent({
  open,
  onOpenChange,
  sale,
  onSuccess,
  currencyCode,
}: Omit<ReturnDialogProps, "sale"> & { sale: SaleWithDetails }) {
  const { user } = useAuth();
  const { storeType } = useStore();
  const [reason, setReason] = useState("");
  const [showConfirm, setShowConfirm] = useState(false);
  const [freshSale, setFreshSale] = useState<SaleWithDetails | null>(null);
  const [includeLinkedExtras, setIncludeLinkedExtras] = useState(false);

  const { data: detailsData, isLoading: loadingSaleItems } = useQuery({
    ...queryKeys.sales.transactionDetails(sale?.id),
    queryFn: () => (sale ? getTransactionDetails(sale.id, storeType) : Promise.resolve(null)),
    enabled: !!sale,
  });
  const saleItems = useMemo(
    () =>
      groupParentAndChildLines<SaleItemDetail>(
        detailsData?.items || [],
        (item) => item.id,
        (item) => item.parent_line_id,
      ),
    [detailsData?.items],
  );
  const hasLinkedAddons = saleItems.some((item) => Boolean(item.parent_line_id));
  const saleServices = detailsData?.services || [];
  const returnMutation = useProcessReturnMutation();

  const {
    selectedItems,
    selectedServices,
    handleToggleItem,
    handleQtyChange,
    handleDiscardQtyChange,
    handleDiscardReasonChange,
    handleDeviceTicks,
    handleToggleService,
    handleServiceQtyChange,
    resetSelection,
    itemsToReturn,
    servicesToReturn,
  } = useReturnSelection(saleItems, saleServices);

  const spotSourcedProductIds = useMemo(
    () => extractSpotSourcedProductIds(sale.payment_details),
    [sale.payment_details],
  );

  const itemsSubtotal = itemsToReturn.reduce(
    (sum, item) => sum + (item.unit_price || 0) * item.returnQuantity,
    0,
  );
  const servicesSubtotal = servicesToReturn.reduce(
    (sum, s) => sum + (s.unitPrice || 0) * s.returnQuantity,
    0,
  );
  const saleSubtotal = sale?.subtotal || 0;
  const alreadyRefundedAmount = (detailsData?.returnsData || []).reduce(
    (sum, r) => sum + Number(r.total_refunded || 0),
    0,
  );
  const saleTotalAmount = sale?.total_amount ?? sale?.total;
  const remainingRefundableCap =
    saleTotalAmount !== undefined
      ? Math.max(0, saleTotalAmount - alreadyRefundedAmount)
      : undefined;
  const totalRefund = calculateProportionalRefund({
    itemsSubtotal: itemsSubtotal + servicesSubtotal,
    saleSubtotal,
    saleTaxAmount: sale?.tax_amount || 0,
    saleDiscountAmount: sale?.discount_total ?? sale?.discount_amount ?? 0,
    saleTotalAmount,
    alreadyRefundedAmount,
  });

  const commissionOwedBack =
    (sale && saleItems
      ? resellerPatchAfterReturn(
          freshSale ?? sale,
          saleItems,
          itemsToReturn.map((i) => ({ id: i.id, returnQuantity: i.returnQuantity })),
        )?.reseller_commission_owed_back
      : 0) ?? 0;

  const handleInitialSubmit = async () => {
    if (itemsToReturn.length === 0 && servicesToReturn.length === 0) {
      toast.error("Please select at least one item or service to return");
      return;
    }
    setFreshSale(await getSaleById(sale.id));
    setShowConfirm(true);
  };

  const resetFormState = () => {
    resetSelection();
    setReason("");
    setShowConfirm(false);
    setFreshSale(null);
    setIncludeLinkedExtras(false);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      resetFormState();
    }
    onOpenChange(nextOpen);
  };

  const handleSubmit = async () => {
    if (returnMutation.isPending) return;
    try {
      await returnMutation.mutateAsync({
        sale,
        userId: user?.id,
        reason,
        totalRefund,
        itemsToReturn,
        saleItems,
        servicesToReturn,
        currencyCode,
      });
      resetFormState();
      onSuccess();
      onOpenChange(false);
    } catch {
      // no-op — already handled by onError
    }
  };

  return (
    <>
      <ResponsiveModal
        open={open}
        onOpenChange={handleOpenChange}
        title={
          <span className="flex items-center gap-2">
            <RotateCcw className="h-5 w-5 text-accent" />
            Process Return & Refund
          </span>
        }
        description={`Select the items to return for Receipt #${sale.receipt_number || sale.id.substring(0, 8).toUpperCase()}`}
        className="md:max-w-[min(76rem,95vw)] max-h-[90vh] overflow-hidden flex flex-col"
        footer={
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => handleOpenChange(false)}
              disabled={returnMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              onClick={() => void handleInitialSubmit()}
              disabled={returnMutation.isPending || loadingSaleItems}
              className="bg-accent hover:bg-accent/90"
            >
              {returnMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Confirm Return & Refund
            </Button>
          </DialogFooter>
        }
      >
        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6">
          {hasLinkedAddons && (
            <div className="mb-3 flex items-center justify-between gap-2 rounded-lg border bg-muted/30 px-3 py-2 text-xs">
              <label htmlFor="include-linked-extras" className="flex items-center gap-2 font-medium cursor-pointer">
                <Checkbox
                  id="include-linked-extras"
                  checked={includeLinkedExtras}
                  onCheckedChange={(checked) => setIncludeLinkedExtras(checked === true)}
                />
                Include linked extras when selecting a main item
              </label>
            </div>
          )}
          <div className="border rounded-lg overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10"></TableHead>
                  <TableHead>Item</TableHead>
                  <TableHead className="text-right">Qty Sold</TableHead>
                  <TableHead className="text-right">Qty to Return</TableHead>
                  <TableHead className="text-right">Damaged / Discard</TableHead>
                  <TableHead className="text-right">Refund</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loadingSaleItems && (
                  <TableRow>
                    <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                      <Loader2 className="h-4 w-4 animate-spin inline-block mr-2" />
                      Loading items from this sale...
                    </TableCell>
                  </TableRow>
                )}
                {!loadingSaleItems &&
                  saleItems?.map((item) => {
                    const maxQty = getMaxReturnable(item);
                    const selection = selectedItems.get(item.id);
                    return (
                      <Fragment key={item.id}>
                      <ReturnItemRow
                        item={item}
                        quantity={selection?.quantity ?? maxQty}
                        discardQuantity={selection?.discardQuantity ?? 0}
                        discardReason={selection?.discardReason ?? "Damaged / Broken"}
                        selected={selection?.selected || false}
                        maxQty={maxQty}
                        currencyCode={currencyCode}
                        isSpotSourced={isSpotSourcedSaleLine(item, spotSourcedProductIds)}
                        onToggle={() => handleToggleItem(item.id, maxQty, includeLinkedExtras)}
                        onQtyChange={(qty) => handleQtyChange(item.id, qty, maxQty, includeLinkedExtras)}
                        onDiscardQtyChange={(dQty) => handleDiscardQtyChange(item.id, dQty)}
                        onDiscardReasonChange={(dReason) => handleDiscardReasonChange(item.id, dReason)}
                      />
                      {item.devices && (
                        <ReturnDeviceTicksRow devices={item.devices} unitIds={selection?.unitIds ?? []} faultyUnitIds={selection?.faultyUnitIds ?? []}
                          onChange={(restock, faulty) => handleDeviceTicks(item.id, restock, faulty)} />
                      )}
                      </Fragment>
                    );
                  })}
                {!loadingSaleItems &&
                  saleServices?.map((svc) => {
                    const maxQty = Math.max(0, svc.quantity - (svc.returned_quantity || 0));
                    const selection = selectedServices.get(svc.id);
                    return (
                      <ReturnServiceRow
                        key={svc.id}
                        service={svc}
                        quantity={selection?.quantity ?? maxQty}
                        selected={selection?.selected || false}
                        maxQty={maxQty}
                        currencyCode={currencyCode}
                        onToggle={() => handleToggleService(svc.id, maxQty)}
                        onQtyChange={(qty) => handleServiceQtyChange(svc.id, qty, maxQty)}
                      />
                    );
                  })}
              </TableBody>
            </Table>
          </div>

          <div
            data-testid="return-refund-preview"
            className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/20 px-3 py-2 text-sm"
          >
            <span className="font-medium">
              Refund total: {formatCurrency(totalRefund, currencyCode)}
            </span>
            {alreadyRefundedAmount > 0 && remainingRefundableCap !== undefined && (
              <span className="text-xs text-muted-foreground">
                Previously refunded: {formatCurrency(alreadyRefundedAmount, currencyCode)} · Remaining cap:{" "}
                {formatCurrency(remainingRefundableCap, currencyCode)}
              </span>
            )}
          </div>

          <div className="grid gap-2 mt-4">
            <Label htmlFor="reason">Reason for Return</Label>
            <Textarea
              id="reason"
              placeholder="e.g. Expired product, customer change of mind, incorrect dosage"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
        </div>
      </ResponsiveModal>

      <ReturnConfirmDialog
        open={showConfirm}
        onOpenChange={setShowConfirm}
        itemsToReturn={itemsToReturn}
        servicesToReturn={servicesToReturn}
        totalRefund={totalRefund}
        commissionOwedBack={commissionOwedBack}
        currencyCode={currencyCode}
        onConfirm={handleSubmit}
      />
    </>
  );
}

import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { formatCurrency } from "@/lib/utils";
import { isFullyReturned, getMaxReturnable } from "@/lib/utils/returns-calculations";
import { getSaleServices } from "@/lib/db/queries/services";
import { insert, update, query, transaction } from "@/lib/db/local-database";
import { AUDIT_ACTIONS } from "@/lib/db/audit-actions";
import { recordReturnDisposition } from "@/lib/db/queries/returns";
import { getCustomerBalance, getCustomerLoyaltyPoints } from "@/lib/db/queries/customers";
import { revertPrescriptionDispense } from "@/lib/db/queries/prescriptions";
import { calculateLoyaltyPointsAfterSale, calculateReturnPointsAdjustment } from "@/lib/utils/loyalty-calculator";
import type { Sale, SaleWithDetails, SaleItemDetail } from "@/lib/types/sale";
import { getStoredUser } from "@/lib/storage-keys";
import { roundMoney } from "@/lib/utils/pos-calculations";
import { resellerPatchAfterReturn } from "@/lib/utils/reseller-return-adjustment";
import { recordUnitReturns, returnSaleLineDevices } from "@/lib/db/queries/inventory-units-returns";

export type ReturnableItem = SaleItemDetail & {
  returnQuantity: number;
  discardQuantity?: number;
  discardReason?: string;
  stock_batch_id?: string;
  returnUnitIds?: string[];
  faultyUnitIds?: string[];
};

export type ReturnableService = {
  id: string;
  saleServiceId?: string;
  serviceId?: string | null;
  serviceName?: string;
  quantity: number;
  returnQuantity: number;
  unitPrice: number;
  reason?: string;
};

interface ProcessReturnParams {
  sale: SaleWithDetails;
  userId?: string;
  reason: string;
  totalRefund: number;
  itemsToReturn: ReturnableItem[];
  saleItems: SaleItemDetail[];
  servicesToReturn?: ReturnableService[];
  currencyCode?: string;
}

export function useProcessReturnMutation() {
  return useMutation({
    mutationFn: async ({
      sale,
      userId,
      reason,
      totalRefund,
      itemsToReturn,
      saleItems,
      servicesToReturn,
    }: ProcessReturnParams) => {
      // returns.user_id is a constrained foreign key server-side, so a sentinel written here only fails much later and somewhere else:
      // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-hooks-use-process-return-mutation-ts-L40
      if (!userId) {
        throw new Error("Cannot process a return without a signed-in user");
      }

      return transaction(async () => {
        const [storedSale] = await query<Sale>(`SELECT * FROM sales WHERE id = ?`, [sale.id]);
        const authoritativeSale = storedSale ?? sale;
        const priorRefundRows = await query<{ total_refunded: number | null }>(
          `SELECT COALESCE(SUM(total_refunded), 0) as total_refunded FROM returns WHERE sale_id = ? AND (_deleted = 0 OR _deleted IS NULL)`,
          [sale.id],
        );
        const alreadyRefunded = Number(priorRefundRows[0]?.total_refunded || 0);
        const authoritativeTotal = Number(authoritativeSale.total_amount || 0);
        const effectiveRefund = roundMoney(
          Math.min(Math.max(0, totalRefund), Math.max(0, authoritativeTotal - alreadyRefunded)),
        );

        const capScale = totalRefund > effectiveRefund && totalRefund > 0 ? effectiveRefund / totalRefund : 1;

        // 1. Create return record
        const returnId = await insert(
          "returns",
          {
            sale_id: sale.id,
            user_id: userId,
            reason: reason,
            total_refunded: effectiveRefund,
            created_at: new Date().toISOString(),
          },
          { action: AUDIT_ACTIONS.SALE_RETURN },
        );

        // 2. Create return items and restore stock (respecting discard/damage disposition)
        const dumosUser = getStoredUser() ?? {};
        for (const item of itemsToReturn) {
          const totalReturnQty = item.returnQuantity;
          const discardQty = Math.max(0, Math.min(item.discardQuantity || 0, totalReturnQty));

          await insert("return_items", {
            return_id: returnId,
            sale_item_id: item.id,
            product_id: item.product_id,
            quantity: totalReturnQty,
            unit_price: item.unit_price,
            subtotal: roundMoney(item.unit_price * totalReturnQty * capScale),
          });

          const ticked = (item.returnUnitIds?.length ?? 0) + (item.faultyUnitIds?.length ?? 0) > 0;
          if (ticked) {
            await recordUnitReturns({ saleId: sale.id, returnId, restockUnitIds: item.returnUnitIds ?? [], faultyUnitIds: item.faultyUnitIds ?? [], damageReason: item.discardReason, performedBy: dumosUser?.id ?? null });
          }
          const deviceLine = ticked || await returnSaleLineDevices({
            saleId: sale.id,
            productId: item.product_id,
            returnId,
            quantity: totalReturnQty,
            discardQuantity: discardQty,
            damageReason: item.discardReason,
            performedBy: dumosUser?.id ?? null,
          });
          if (!deviceLine) await recordReturnDisposition({
            saleItemId: item.id,
            productId: item.product_id,
            costPrice: item.cost_price || 0,
            legacyStockBatchId: item.stock_batch_id,
            returnQuantity: totalReturnQty,
            discardQuantity: discardQty,
            discardReason: item.discardReason,
            returnId,
            saleId: sale.id,
            performedBy: dumosUser?.id,
          });
        }

        if (servicesToReturn && servicesToReturn.length > 0) {
          for (const srv of servicesToReturn) {
            if (srv.returnQuantity <= 0) continue;
            await insert("return_services", {
              return_id: returnId,
              sale_service_id: srv.saleServiceId || srv.id,
              quantity: srv.returnQuantity,
              refund_amount: roundMoney(srv.unitPrice * srv.returnQuantity),
              reason: srv.reason || reason || null,
            });
          }
        }

        // 3. Mark sale as returned once every line item's full remaining balance has been returned (across this and any prior returns), not just when…
        // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-hooks-use-process-return-mutation-ts-L87
        const allItemsReturned =
          isFullyReturned(
            saleItems,
            itemsToReturn.map((i) => ({ id: i.id, returnQuantity: i.returnQuantity })),
          ) &&
          (await getSaleServices(sale.id)).every((s) => getMaxReturnable(s) === 0);
        const resellerPatch = resellerPatchAfterReturn(
          authoritativeSale,
          saleItems,
          itemsToReturn.map((i) => ({ id: i.id, returnQuantity: i.returnQuantity })),
        );
        await update("sales", sale.id, {
          payment_status: allItemsReturned ? "refunded" : "partially_refunded",
          ...resellerPatch,
        });

        // A full return of a prescription-linked sale undoes the dispense or rolls back the refill.
        // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-hooks-use-process-return-mutation-ts-L98
        if (authoritativeSale.prescription_id && allItemsReturned) {
          let isRefill = false;
          if (authoritativeSale.payment_details) {
            try {
              const details =
                typeof authoritativeSale.payment_details === "string"
                  ? JSON.parse(authoritativeSale.payment_details)
                  : authoritativeSale.payment_details;
              isRefill = Boolean(details?.is_refill);
            } catch {
              // Ignore invalid JSON
            }
          }
          await revertPrescriptionDispense(authoritativeSale.prescription_id, isRefill);
        }

        // If any part of this sale was paid on credit, returning goods must also reduce what the customer owes, otherwise they're still on the hook fo…
        // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-hooks-use-process-return-mutation-ts-L106
        const returnCustomerId = authoritativeSale.customer_id;
        if (returnCustomerId) {
          let creditFraction = 0;
          if (authoritativeSale.payment_method === "credit") {
            creditFraction = 1;
          } else if (authoritativeSale.payment_method === "mixed" && authoritativeSale.payment_details) {
            try {
              const details =
                typeof authoritativeSale.payment_details === "string"
                  ? JSON.parse(authoritativeSale.payment_details)
                  : authoritativeSale.payment_details;
              const splits = Array.isArray(details) ? details : details?.splits;
              const creditAmount =
                splits?.find((s: { method: string; amount: number }) => s.method === "credit")
                  ?.amount || 0;
              creditFraction =
                (authoritativeSale.total_amount || 0) > 0
                  ? creditAmount / authoritativeSale.total_amount
                  : 0;
            } catch {
              // payment_details wasn't valid JSON, no credit portion to reduce
            }
          }

          if (creditFraction > 0) {
            const creditPortionOfRefund = effectiveRefund * creditFraction;

            // The credit portion of a return covers debt forgiveness up to what this sale still owes.
            // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-hooks-use-process-return-mutation-ts-L134
            const owed = Math.max(
              0,
              (authoritativeSale.total_amount || 0) - (authoritativeSale.amount_paid || 0),
            );
            const forgiven = Math.min(owed, creditPortionOfRefund);
            const surplusPaid = creditPortionOfRefund - forgiven;

            const balanceRows = await getCustomerBalance(returnCustomerId);
            const currentBalance = balanceRows[0]?.balance || 0;
            // Any surplus beyond this sale's remaining debt reduces customer balance across other sales
            const additionalForgiven = Math.min(Math.max(0, currentBalance - forgiven), surplusPaid);
            const totalDebtForgiven = forgiven + additionalForgiven;

            await update("customers", returnCustomerId, {
              outstanding_balance: roundMoney(Math.max(0, currentBalance - totalDebtForgiven)),
            });

            if (forgiven > 0) {
              await update("sales", sale.id, {
                amount_paid: roundMoney((authoritativeSale.amount_paid || 0) + forgiven),
              });
            }
          }

          // A return must also undo its proportional share of whatever this sale did to the customer's points balance — otherwise a customer keeps point…
          // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-hooks-use-process-return-mutation-ts-L167
          const itemsSubtotal = itemsToReturn.reduce(
            (sum, i) => sum + (i.unit_price || 0) * i.returnQuantity,
            0,
          );
          const servicesSubtotal = (servicesToReturn ?? []).reduce(
            (sum, s) => sum + (s.unitPrice || 0) * s.returnQuantity,
            0,
          );
          const baseSubtotal = authoritativeSale.subtotal || sale.subtotal || 0;
          const returnShare = baseSubtotal > 0 ? (itemsSubtotal + servicesSubtotal) / baseSubtotal : 0;
          const { clawback: pointsEarnedClawback, refund: pointsRedeemedRefund } =
            calculateReturnPointsAdjustment(
              authoritativeSale.points_earned || 0,
              authoritativeSale.points_redeemed || 0,
              returnShare,
            );

          if (pointsEarnedClawback > 0 || pointsRedeemedRefund > 0) {
            const pointsRows = await getCustomerLoyaltyPoints(returnCustomerId);
            const currentPoints = pointsRows[0]?.loyalty_points || 0;
            await update("customers", returnCustomerId, {
              loyalty_points: calculateLoyaltyPointsAfterSale(
                currentPoints,
                pointsRedeemedRefund,
                pointsEarnedClawback,
              ),
            });

            if (pointsEarnedClawback > 0) {
              await insert("loyalty_transactions", {
                customer_id: returnCustomerId,
                points: -pointsEarnedClawback,
                type: "earned",
                transaction_id: returnId,
                created_at: new Date().toISOString(),
              });
            }
            if (pointsRedeemedRefund > 0) {
              await insert("loyalty_transactions", {
                customer_id: returnCustomerId,
                points: pointsRedeemedRefund,
                type: "redeemed",
                transaction_id: returnId,
                created_at: new Date().toISOString(),
              });
            }
          }
        }
        return effectiveRefund;
      });
    },
    onSuccess: (effectiveRefund, { totalRefund, currencyCode }) => {
      toast.success(
        `Return processed. Refund amount: ${formatCurrency(effectiveRefund ?? totalRefund, currencyCode)}`,
      );
    },
    onError: (error) => {
      console.error("Return failed", error);
      toast.error("Failed to process return");
    },
  });
}

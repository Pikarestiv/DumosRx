import { insert, query, update, transaction as runInTransaction } from "@/lib/db/local-database";
import { UnitRequiredError } from "@/lib/db/queries/inventory-sale-units";
import { generateId } from "@/lib/db/core";
import { getCustomerBalance } from "@/lib/db/queries/customers";
import { recordSaleItemStock } from "@/lib/db/queries/inventory";
import { updatePrescriptionStatus, dispensePrescriptionRefill } from "@/lib/db/queries/prescriptions";
import { applyLoyaltyPointsForSale, type PaymentMethod, type PaymentSplit } from "./use-pos-payment-helpers";
import { calculateTaxPercentage, calculateMixedAmountPaid, calculateMixedChangeDue, calculateSalePaymentStatus, calculateMaxAllowedCreditSplit, roundMoney } from "@/lib/utils/pos-calculations";
import type { CartItem, RedeemedOption } from "./use-pos-cart-store";
import type { Customer } from "@/lib/types/customer";
import type { StoreType } from "@/lib/constants/store-types";
import { saleLineLabel } from "@/lib/utils/sale-line-label";
import { orderParentLinesFirst } from "@/lib/utils/sale-lines-hierarchy";
import { terminology } from "@/lib/context/store-terminology";
import { capitalizeWords } from "@/lib/hooks/use-uppercase-display";

export class ProductUnavailableError extends Error {}
export class StandaloneAddonError extends Error {}

async function assertEveryLineAvailableAndHierarchyValid(
  cart: CartItem[],
  storeType: StoreType,
): Promise<void> {
  const lines = cart.filter((item) => item.item_type !== "service");
  if (lines.length === 0) return;
  const ids = lines.map((item) => item.product_id || item.id);
  const placeholders = ids.map(() => "?").join(", ");
  const dbRows = await query<{ id: string; is_available: number | null; is_addon: number | null; unit_tracking: string | null }>(
    `SELECT id, is_available, is_addon, unit_tracking FROM products WHERE id IN (${placeholders})`,
    ids,
  );
  const dbMap = new Map(dbRows.map((row) => [row.id, row]));

  const parentIds = new Set(
    lines
      .filter((item) => !item.parent_cart_line_id && !item.is_addon && dbMap.get(item.product_id || item.id)?.is_addon !== 1)
      .map((item) => item.id),
  );

  for (const line of lines) {
    const row = dbMap.get(line.product_id || line.id);
    if (row?.unit_tracking && !line.is_spot_sourced && (line.unit_picks?.length ?? 0) !== line.quantity) {
      throw new UnitRequiredError(capitalizeWords(line.name));
    }
    if (row?.is_available === 0) {
      throw new ProductUnavailableError(
        terminology(storeType).unavailable_toast.replace("{name}", capitalizeWords(line.name)),
      );
    }
    const isAddon = line.is_addon === true || row?.is_addon === 1;
    if (isAddon && (!line.parent_cart_line_id || !parentIds.has(line.parent_cart_line_id))) {
      throw new StandaloneAddonError(
        "Add-on items cannot be sold without a linked main menu item.",
      );
    }
  }
}

export interface SaleWriteInput {
  cart: CartItem[];
  subtotal: number;
  tax: number;
  total: number;
  discount: number;
  rawDiscount: number;
  discountType: "fixed" | "percentage";
  redeemedOption: RedeemedOption | null;
  selectedCustomer: Customer | null;
  canUseLoyaltyProgram: boolean;
  isResellerSale: boolean;
  markupType: "reseller" | "store" | null;
  resellerCommissionPercentage: number;
  resellerMarkup: number;
  resellerCommissionAmount: number;
  paymentMethod: PaymentMethod;
  amountPaid: string;
  paymentSplits: PaymentSplit[];
  selectedAccountId: string;
  saleNote: string;
  dispensedRxId?: string | null;
  isRefillDispense: boolean;
  cashierId: string | null;
  transactionNumber: string;
  earnedPoints: number;
  recordShortfallAsOwed?: boolean;
  storeType: StoreType;
}

export async function writeSaleTransaction({
  cart,
  subtotal,
  tax,
  total,
  discount,
  rawDiscount,
  discountType,
  redeemedOption,
  selectedCustomer,
  canUseLoyaltyProgram,
  isResellerSale,
  markupType,
  resellerCommissionPercentage,
  resellerMarkup,
  resellerCommissionAmount,
  paymentMethod,
  amountPaid,
  paymentSplits,
  selectedAccountId,
  saleNote = "",
  dispensedRxId,
  isRefillDispense,
  cashierId,
  transactionNumber,
  earnedPoints,
  recordShortfallAsOwed = false,
  storeType,
}: SaleWriteInput): Promise<string> {
  // A store-markup sale has no reseller to pay, so there's nothing to redeem later - settle it right here, at checkout, instead of leaving it si…
  // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-hooks-use-pos-payment-ts-L174
  const isStoreMarkup = isResellerSale && markupType === "store";
  await assertEveryLineAvailableAndHierarchyValid(cart, storeType);

  // Every write below (the sale row, its line items + stock deduction, any credit-balance update, loyalty points) must land together or not at a…
  // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-hooks-use-pos-payment-ts-L180
  return runInTransaction(async () => {
    // Pre-generated (rather than letting insert() assign one) so every other write this sale makes - line items, stock deduction, credit-balance u…
    // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-hooks-use-pos-payment-ts-L188
    const newSaleId = generateId();
    const spotSourcedItems = cart.filter((i) => i.is_spot_sourced);
    const spotSummary = spotSourcedItems.length > 0
      ? ` [Spot Sourced: ${spotSourcedItems.map((i) => `${i.quantity}x ${i.name}`).join(", ")}]`
      : "";

    await insert("sales", {
      id: newSaleId,
      transaction_number: transactionNumber || `TXN-${Date.now()}`,
      customer_id: selectedCustomer?.id || null,
      user_id: cashierId || null,
      subtotal: subtotal ?? 0,
      discount_total: discount ?? 0,
      discount_amount: rawDiscount ?? 0,
      discount_percentage: discountType === "percentage" ? (rawDiscount ?? 0) : 0,
      discount_type: discountType || null,
      tax_amount: tax ?? 0,
      // Derived from the actual charged amounts rather than hardcoded, so it always matches whatever VAT rate was really applied (the store's config…
      // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-hooks-use-pos-payment-ts-L206
      tax_percentage: calculateTaxPercentage(tax, subtotal),
      total_amount: total,
      amount_paid:
        paymentMethod === "cash"
          ? roundMoney(Number.parseFloat(amountPaid) || total)
          : paymentMethod === "mixed"
            ? calculateMixedAmountPaid(paymentSplits)
            : paymentMethod === "credit"
              ? 0
              : total,
      change_given: roundMoney(
        paymentMethod === "cash"
          ? Math.max(0, (Number.parseFloat(amountPaid) || 0) - total)
          : paymentMethod === "mixed"
            ? calculateMixedChangeDue(paymentSplits, total)
            : 0,
      ),
      points_earned: earnedPoints ?? 0,
      // Only ever set when a customer is selected — the UI gates the redemption picker on that already, but guard here too in case a stale redemptio…
      // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-hooks-use-pos-payment-ts-L227
      points_redeemed:
        selectedCustomer && canUseLoyaltyProgram
          ? redeemedOption?.pointsCost || 0
          : 0,
      payment_method: paymentMethod,
      payment_status: calculateSalePaymentStatus(paymentMethod, paymentSplits),
      payment_details: JSON.stringify({
        splits: paymentMethod === "mixed" ? paymentSplits : [],
        accountId:
          paymentMethod === "card" || paymentMethod === "transfer"
            ? selectedAccountId
            : null,
        ...(isRefillDispense ? { is_refill: true } : {}),
        ...(spotSourcedItems.length > 0
          ? {
              spot_sourcing: spotSourcedItems.map((i) => ({
                product_id: i.product_id || i.id,
                product_name: i.name,
                quantity: i.quantity,
                unit_cost: i.sourcing_cost ?? i.cost_price ?? 0,
                payment_source: i.sourcing_payment_source || "cash_drawer",
                partner: i.sourcing_partner || null,
              })),
            }
          : {}),
      }),
      transaction_date: new Date().toISOString(),
      receipt_printed: 0,
      notes: ((saleNote || "").trim() || "POS Sale") + spotSummary,
      prescription_id: dispensedRxId || null,
      is_reseller_sale: isResellerSale ? 1 : 0,
      markup_type: isResellerSale ? markupType : null,
      reseller_commission_percentage: isResellerSale ? resellerCommissionPercentage : 0,
      reseller_commission_amount: resellerCommissionAmount,
      reseller_markup_amount: resellerMarkup,
      ...(isStoreMarkup && {
        reseller_commission_redeemed: 1,
        reseller_commission_redeemed_amount: 0,
        reseller_commission_claim_type: "store_claim",
        reseller_commission_redeemed_at: new Date().toISOString(),
        reseller_commission_redeemed_by: cashierId,
      }),
    }, { correlationId: newSaleId });

    const cartLineToSaleItemId = new Map<string, string>();
    const orderedCart = orderParentLinesFirst(cart, (item) => item.parent_cart_line_id);

    for (const item of orderedCart) {
      if (item.item_type === "service") {
        await insert(
          "sale_services",
          {
            sale_id: newSaleId,
            service_id: item.id,
            service_name: item.name,
            quantity: item.quantity,
            unit_price: item.unit_price,
            total_price: item.subtotal,
            notes: null,
          },
          { correlationId: newSaleId },
        );
      } else if (item.is_spot_sourced) {
        const sourcingCost = item.sourcing_cost ?? item.cost_price ?? 0;
        const parentSaleItemId = item.parent_cart_line_id
          ? cartLineToSaleItemId.get(item.parent_cart_line_id) ?? null
          : null;
        const saleItemId = await recordSaleItemStock({
          saleId: newSaleId,
          productId: item.product_id || item.id,
          quantity: item.quantity,
          unitPrice: item.unit_price,
          listPrice: item.original_unit_price,
          costPrice: sourcingCost,
          subtotal: item.subtotal,
          cashierId,
          correlationId: newSaleId,
          recordShortfallAsOwed: false,
          isSpotSourced: true,
          productName: saleLineLabel(item.name, item.strength, storeType),
          parentLineId: parentSaleItemId,
        });
        cartLineToSaleItemId.set(item.id, saleItemId);
      } else {
        const parentSaleItemId = item.parent_cart_line_id
          ? cartLineToSaleItemId.get(item.parent_cart_line_id) ?? null
          : null;
        const saleItemId = await recordSaleItemStock({
          saleId: newSaleId,
          productId: item.product_id || item.id,
          quantity: item.quantity,
          unitPrice: item.unit_price,
          listPrice: item.original_unit_price,
          costPrice: item.cost_price ?? null,
          subtotal: item.subtotal,
          cashierId,
          correlationId: newSaleId,
          recordShortfallAsOwed,
          productName: saleLineLabel(item.name, item.strength, storeType),
          parentLineId: parentSaleItemId,
          units: item.unit_picks,
        });
        cartLineToSaleItemId.set(item.id, saleItemId);
      }
    }

    // Re-read the current balance rather than trusting selectedCustomer (captured when the cashier picked the customer, possibly stale by the time…
    // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-hooks-use-pos-payment-ts-L274
    if (paymentMethod === "credit" && selectedCustomer) {
      const balanceRows = await getCustomerBalance(selectedCustomer.id);
      const currentBalance = balanceRows[0]?.balance || 0;
      await update(
        "customers",
        selectedCustomer.id,
        { outstanding_balance: roundMoney(currentBalance + total) },
        { correlationId: newSaleId },
      );
    } else if (paymentMethod === "mixed" && selectedCustomer) {
      const creditSplit = paymentSplits.find((s) => s.method === "credit");
      // Clamped to what this sale can actually still owe:
      // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-hooks-use-pos-payment-ts-L290
      const creditOwed = Math.min(
        creditSplit?.amount ?? 0,
        calculateMaxAllowedCreditSplit(paymentSplits, total),
      );
      if (creditOwed > 0) {
        const balanceRows = await getCustomerBalance(selectedCustomer.id);
        const currentBalance = balanceRows[0]?.balance || 0;
        await update(
          "customers",
          selectedCustomer.id,
          { outstanding_balance: roundMoney(currentBalance + creditOwed) },
          { correlationId: newSaleId },
        );
      }
    }

    await applyLoyaltyPointsForSale({
      selectedCustomer,
      canUseLoyaltyProgram,
      earnedPoints,
      redeemedOption,
      saleId: newSaleId,
      correlationId: newSaleId,
    });

    // Committed inside the same transaction as the sale itself, not after it:
    // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-hooks-use-pos-payment-ts-L319
    if (dispensedRxId) {
      if (isRefillDispense) {
        await dispensePrescriptionRefill(dispensedRxId);
      } else {
        await updatePrescriptionStatus(dispensedRxId, "completed");
      }
    }

    return newSaleId;
  });
}

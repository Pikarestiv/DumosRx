import type { SaleWithDetails, SaleItemDetail, SaleServiceDetail } from "@/lib/types/sale";
import { groupParentAndChildLines } from "@/lib/utils/sale-lines-hierarchy";
import type { ReceiptTransaction } from "./receipt-view";

export function saleToReceiptTransaction(
  sale: SaleWithDetails,
  items: (SaleItemDetail | SaleServiceDetail)[],
): ReceiptTransaction {
  let paymentSplits;
  if (sale.payment_method === "mixed" && sale.payment_details) {
    try {
      const parsed =
        typeof sale.payment_details === "string"
          ? JSON.parse(sale.payment_details)
          : sale.payment_details;
      paymentSplits = Array.isArray(parsed) ? parsed : parsed?.splits;
    } catch {
      // payment_details wasn't valid JSON, fall back to the plain method line
    }
  }

  return {
    id: sale.id,
    transactionNumber: sale.transaction_number,
    transaction_number: sale.transaction_number,
    date: sale.transaction_date || sale.created_at || "",
    cashier: sale.cashier_name || sale.user_name || sale.cashier,
    items: groupParentAndChildLines(
      items,
      (item) => item.id,
      (item) => ("parent_line_id" in item ? item.parent_line_id : null),
    ).map((item) => ({
      id: item.id,
      parent_line_id: "parent_line_id" in item ? item.parent_line_id ?? null : null,
      name:
        "service_name" in item && item.service_name
          ? `${item.service_name} (Service)`
          : ("product_name" in item ? item.product_name : item.name) || "Unknown Item",
      quantity: item.quantity,
      unit_price: item.unit_price,
      subtotal: item.total_price ?? item.subtotal ?? item.unit_price * item.quantity,
      device_labels: "device_identifiers" in item && item.device_identifiers ? item.device_identifiers.split(", ") : undefined,
    })),
    customer: sale.customer_name
      ? { name: sale.customer_name, phone: sale.customer_phone }
      : null,
    subtotal: sale.subtotal ?? 0,
    tax: sale.tax_amount ?? sale.tax ?? 0,
    discount: sale.discount_total ?? sale.discount_amount ?? sale.discount ?? 0,
    total: sale.total_amount ?? sale.total ?? 0,
    paymentMethod: sale.payment_method || "cash",
    amountPaid: sale.amount_paid ?? sale.total_amount ?? sale.total ?? 0,
    change: sale.change_given ?? sale.change ?? 0,
    paymentSplits,
  };
}

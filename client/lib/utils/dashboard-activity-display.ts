import { format, isSameDay, isSameYear, subDays } from "date-fns";
import { getTypeLabel, resolveMovementDisplayType } from "@/components/stock-batch/stock-movement-utils";
import { isReceivablePurchaseOrderStatus } from "@/lib/db/procurement";
import { toUtcInstant } from "@/lib/utils/date-utils";
import type { DashboardActivity } from "@/lib/types/dashboard-activity";

export type ActivityTone = "in" | "out" | "pending" | "plain";

export interface ActivityDisplay {
  title: string;
  detail: string;
  amount: string | null;
  tone: ActivityTone;
}

export interface ActivityFormatters {
  name: (value: string) => string;
  money: (amount: number) => string;
}

const MINUS = "−";

function methodLabel(method: string | null | undefined): string {
  switch ((method ?? "").toLowerCase()) {
    case "cash":
      return "Cash";
    case "card":
      return "Card";
    case "transfer":
    case "mobile":
      return "Transfer";
    case "credit":
      return "On credit";
    case "mixed":
      return "Split payment";
    default:
      return "";
  }
}

function poStatusLabel(status: string | null | undefined): string {
  if (status === "partially_received") return "Partly received";
  if (status && isReceivablePurchaseOrderStatus(status)) return "Not received yet";
  return status === "received" || status === "closed" ? "Received" : "";
}

function lineSummary(row: DashboardActivity, name: ActivityFormatters["name"]): string {
  if (!row.first_item_name) return "";
  const quantity = Number(row.first_item_quantity) || 1;
  const others = Math.max(0, (Number(row.item_count) || 1) - 1);
  return `${name(row.first_item_name)} ×${quantity}${others > 0 ? ` and ${others} more` : ""}`;
}

const joinDetail = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(" · ");
const titled = (label: string, subject: string) => (subject ? `${label}: ${subject}` : label);
const amountOf = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) && n !== 0 ? Math.abs(n) : null;
};

export function describeDashboardActivity(row: DashboardActivity, fmt: ActivityFormatters): ActivityDisplay {
  const money = (value: unknown, sign = "") => {
    const n = amountOf(value);
    return n === null ? null : `${sign}${fmt.money(n)}`;
  };
  switch (row.activity_type) {
    case "sale":
      return {
        title: titled(row.prescription_id ? "Prescription sale" : "Sale", lineSummary(row, fmt.name)),
        detail: joinDetail(methodLabel(row.payment_method), row.cashier_name),
        amount: money(row.total_amount ?? row.total),
        tone: "in",
      };
    case "return": {
      const method = methodLabel(row.sale_payment_method);
      const refund = method && method !== "Split payment" && method !== "On credit" ? `${method} refund` : "Refund";
      return {
        title: titled("Return", lineSummary(row, fmt.name)),
        detail: joinDetail(refund, row.cashier_name),
        amount: money(row.total_refunded, MINUS),
        tone: "out",
      };
    }
    case "purchase_order":
      return {
        title: row.supplier_name ? `Purchase order to ${row.supplier_name}` : "Purchase order",
        detail: joinDetail(poStatusLabel(row.status), row.ordered_by_name),
        amount: money(row.total_amount),
        tone: row.status && isReceivablePurchaseOrderStatus(row.status) ? "pending" : "plain",
      };
    case "product":
      return {
        title: titled("New product", row.name ? fmt.name(row.name) : ""),
        detail: amountOf(row.selling_price) === null ? "" : `Sells for ${fmt.money(Number(row.selling_price))}`,
        amount: null,
        tone: "plain",
      };
    case "expense":
      return {
        title: titled("Expense", row.category ?? ""),
        detail: joinDetail(row.recorded_by_name),
        amount: money(row.amount, MINUS),
        tone: "out",
      };
    case "stock_movement": {
      const quantity = Math.abs(Number(row.quantity) || 0);
      const subject = row.product_name ? `${fmt.name(row.product_name)} ×${quantity}` : `${quantity} units`;
      return {
        title: titled(getTypeLabel(resolveMovementDisplayType(row)), subject),
        detail: joinDetail(row.performed_by_name),
        amount: null,
        tone: "plain",
      };
    }
    case "prescription":
      return {
        title: titled("Prescription", row.patient_name ?? ""),
        detail: joinDetail(row.created_by_name),
        amount: money(row.total_cost),
        tone: "plain",
      };
  }
}

export function activityInstant(row: Pick<DashboardActivity, "created_at" | "date" | "transaction_date">): Date | null {
  const raw = row.created_at || row.date || row.transaction_date;
  if (!raw) return null;
  const date = new Date(toUtcInstant(raw));
  return Number.isNaN(date.getTime()) ? null : date;
}

export function activityDayLabel(at: Date, now: Date): string {
  if (isSameDay(at, now)) return "TODAY";
  if (isSameDay(at, subDays(now, 1))) return "YESTERDAY";
  return format(at, isSameYear(at, now) ? "EEE d MMM" : "EEE d MMM yyyy").toUpperCase();
}

export function groupByDay<T>(items: T[], instantOf: (item: T) => Date | null, now: Date): { label: string; items: T[] }[] {
  const groups: { label: string; items: T[] }[] = [];
  for (const item of items) {
    const at = instantOf(item);
    const label = at ? activityDayLabel(at, now) : "EARLIER";
    const last = groups[groups.length - 1];
    if (last?.label === label) last.items.push(item);
    else groups.push({ label, items: [item] });
  }
  return groups;
}

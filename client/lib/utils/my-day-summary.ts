import { WHATSAPP_SHARE_URL } from "@/lib/constants";
import { formatDateSafe, parseLocalDateOnly } from "@/lib/utils/date-utils";
import type { PaymentBucket } from "@/lib/utils/sale-payment-parts";
import type { FigureBreakdown } from "@/lib/utils/daily-close-breakdown";

export interface MyDaySummary {
  staffName: string;
  storeName: string;
  day: string;
  sales: number;
  total: number;
  byMethod: Record<PaymentBucket, number>;
  refunds: number;
  cash: FigureBreakdown;
}

const METHOD_LABELS: [PaymentBucket, string][] = [
  ["cash", "Cash"],
  ["transfer", "Transfer"],
  ["card", "POS / Card"],
  ["credit", "On credit"],
  ["other", "Other"],
];

export function buildMyDayMessage(summary: MyDaySummary, money: (n: number) => string): string {
  const methods = METHOD_LABELS.filter(([key]) => summary.byMethod[key] > 0)
    .map(([key, label]) => `${label} ${money(summary.byMethod[key])}`)
    .join(" · ");
  const [received, ...deductions] = summary.cash.lines;
  const cashSteps = [
    `${received.label} ${money(received.amount)}`,
    ...deductions.filter((line) => line.amount !== 0).map((line) => `− ${line.label} ${money(Math.abs(line.amount))}`),
  ].join(" ");
  return [
    `Daily close · ${formatDateSafe(parseLocalDateOnly(summary.day), "EEE dd/MM/yyyy", summary.day)}`,
    `${summary.staffName} · ${summary.storeName}`,
    summary.sales > 0 ? `${summary.sales} sale${summary.sales === 1 ? "" : "s"} · ${money(summary.total)}` : "No sales",
    ...(methods ? [`Before refunds: ${methods}`] : []),
    `Refunds ${money(summary.refunds)}`,
    cashSteps,
    `Cash from my sales to hand in: ${money(summary.cash.total)} (plus the opening float)`,
  ].join("\n");
}

export function myDayWhatsAppLink(message: string): string {
  return `${WHATSAPP_SHARE_URL}?text=${encodeURIComponent(message)}`;
}

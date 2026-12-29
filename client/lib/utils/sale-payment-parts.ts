export type PaymentBucket = "cash" | "card" | "transfer" | "credit" | "other";

export interface PayableSale {
  payment_method?: string | null;
  payment_details?: string | null;
  total_amount: number;
  change_given?: number | null;
}

const BUCKETS: PaymentBucket[] = ["cash", "card", "transfer", "credit", "other"];

function bucketFor(method: unknown): PaymentBucket {
  const value = typeof method === "string" ? method.toLowerCase() : "";
  if (value === "mobile") return "transfer";
  return value === "cash" || value === "card" || value === "transfer" || value === "credit" ? value : "other";
}

function readSplits(details: string | null | undefined): { method: unknown; amount: number }[] {
  if (!details) return [];
  try {
    const parsed = JSON.parse(details) as { splits?: { method?: unknown; amount?: unknown }[] };
    return Array.isArray(parsed.splits)
      ? parsed.splits.map((s) => ({ method: s.method, amount: Math.max(0, Number(s.amount) || 0) }))
      : [];
  } catch {
    return [];
  }
}

export function salePaymentParts(sale: PayableSale): Record<PaymentBucket, number> {
  const parts: Record<PaymentBucket, number> = { cash: 0, card: 0, transfer: 0, credit: 0, other: 0 };
  const total = sale.total_amount || 0;
  if ((sale.payment_method ?? "").toLowerCase() !== "mixed") {
    parts[bucketFor(sale.payment_method)] = total;
    return parts;
  }
  const raw: Record<PaymentBucket, number> = { cash: 0, card: 0, transfer: 0, credit: 0, other: 0 };
  for (const split of readSplits(sale.payment_details)) raw[bucketFor(split.method)] += split.amount;
  raw.cash = Math.max(0, raw.cash - Math.max(0, sale.change_given || 0));
  const sum = BUCKETS.reduce((acc, b) => acc + raw[b], 0);
  if (sum <= 0) {
    parts.other = total;
    return parts;
  }
  for (const b of BUCKETS) parts[b] = (raw[b] / sum) * total;
  return parts;
}

export interface DaySalesTotals {
  total: number;
  count: number;
  byMethod: Record<PaymentBucket, number>;
  methodCounts: Record<PaymentBucket, number>;
}

export function daySalesTotals(sales: PayableSale[]): DaySalesTotals {
  const byMethod: Record<PaymentBucket, number> = { cash: 0, card: 0, transfer: 0, credit: 0, other: 0 };
  const methodCounts: Record<PaymentBucket, number> = { cash: 0, card: 0, transfer: 0, credit: 0, other: 0 };
  let total = 0;
  for (const sale of sales) {
    total += sale.total_amount || 0;
    const parts = salePaymentParts(sale);
    for (const b of BUCKETS) {
      byMethod[b] += parts[b];
      if (parts[b] > 0) methodCounts[b] += 1;
    }
  }
  return { total, count: sales.length, byMethod, methodCounts };
}

export function saleUsesMethod(sale: PayableSale, method: string): boolean {
  if (method === "all") return true;
  return salePaymentParts(sale)[bucketFor(method)] > 0;
}

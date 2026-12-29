import { roundMoney } from "@/lib/utils/pos-calculations";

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

interface ParsedDetails {
  accountId: string | null;
  splits: { method: unknown; amount: number; accountId: string | null }[];
}

const asAccountId = (value: unknown) => (typeof value === "string" && value ? value : null);

function readDetails(details: string | null | undefined): ParsedDetails {
  if (!details) return { accountId: null, splits: [] };
  try {
    const parsed = JSON.parse(details) as { accountId?: unknown; splits?: { method?: unknown; amount?: unknown; accountId?: unknown }[] };
    return {
      accountId: asAccountId(parsed?.accountId),
      splits: Array.isArray(parsed?.splits)
        ? parsed.splits.map((s) => ({ method: s?.method, amount: Math.max(0, Number(s?.amount) || 0), accountId: asAccountId(s?.accountId) }))
        : [],
    };
  } catch {
    return { accountId: null, splits: [] };
  }
}

export const readSplits = (details: string | null | undefined) => readDetails(details).splits;
export const isCashMethod = (method: unknown) => bucketFor(method) === "cash";

export interface AccountPart {
  method: "card" | "transfer";
  accountId: string | null;
  amount: number;
}

export function saleAccountParts(sale: PayableSale): AccountPart[] {
  const { accountId, splits } = readDetails(sale.payment_details);
  const total = sale.total_amount || 0;
  const accountMethod = (method: unknown) => {
    const bucket = bucketFor(method);
    return bucket === "card" || bucket === "transfer" ? bucket : null;
  };
  if ((sale.payment_method ?? "").toLowerCase() !== "mixed") {
    const method = accountMethod(sale.payment_method);
    return method ? [{ method, accountId, amount: total }] : [];
  }
  const parts = salePaymentParts(sale);
  const raw = { card: 0, transfer: 0 };
  for (const split of splits) {
    const method = accountMethod(split.method);
    if (method) raw[method] += split.amount;
  }
  return splits.flatMap((split) => {
    const method = accountMethod(split.method);
    return method && raw[method] > 0 ? [{ method, accountId: split.accountId, amount: (split.amount / raw[method]) * parts[method] }] : [];
  });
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
  return { total: roundMoney(total), count: sales.length, byMethod: roundedParts(byMethod, total), methodCounts };
}

function roundedParts(parts: Record<PaymentBucket, number>, total: number): Record<PaymentBucket, number> {
  const rounded = { ...parts };
  for (const b of BUCKETS) rounded[b] = roundMoney(parts[b]);
  const largest = BUCKETS.reduce((max, b) => (rounded[b] > rounded[max] ? b : max), BUCKETS[0]);
  const residueKobo = Math.round(total * 100) - BUCKETS.reduce((sum, b) => sum + Math.round(rounded[b] * 100), 0);
  rounded[largest] = roundMoney(rounded[largest] + residueKobo / 100);
  return rounded;
}

export function saleUsesMethod(sale: PayableSale, method: string): boolean {
  if (method === "all") return true;
  return salePaymentParts(sale)[bucketFor(method)] > 0;
}

import { formatTableLabel } from "@/components/activity-log/describe-activity";
import { capitalizeWords } from "@/lib/hooks/use-uppercase-display";
import type { RecordDetail } from "@/lib/db/queries/sync-activity";

export type ChangeIcon = "sale" | "stock" | "product" | "customer" | "price" | "other";

export interface ChangeLabel {
  title: string;
  detail: string[];
  icon: ChangeIcon;
}

const ICONS = new Map<string, ChangeIcon>([
  ["sales", "sale"],
  ["stock_batches", "stock"],
  ["stock_movements", "stock"],
  ["purchase_orders", "stock"],
  ["products", "product"],
  ["customers", "customer"],
]);

export function changeNoun(tableName: string): string {
  return formatTableLabel(tableName).toLowerCase();
}

export function pluralNoun(noun: string, count: number): string {
  if (count === 1) return noun;
  if (/(ch|sh|s|x)$/.test(noun)) return `${noun}es`;
  if (/[^aeiou]y$/.test(noun)) return `${noun.slice(0, -1)}ies`;
  return `${noun}s`;
}

/** "Deleted stock batch", "New customer", "Product edited". */
export function actionPhrase(tableName: string, operation: string, count = 1): string {
  const noun = pluralNoun(changeNoun(tableName), count);
  if (operation === "DELETE") return `deleted ${noun}`;
  if (operation === "INSERT") return `new ${noun}`;
  return `edited ${noun}`;
}

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function movementTitle(detail: RecordDetail): string {
  if (detail.movement_type === "purchase") return "Stock received";
  if (detail.movement_type === "adjustment") return "Stock adjusted";
  if (detail.movement_type === "transfer_in" || detail.movement_type === "transfer_out") return "Stock moved";
  return "Stock change";
}

export function describeChange(
  detail: RecordDetail & { operation: string },
  formatMoney: (amount: number) => string,
): ChangeLabel {
  const icon = ICONS.get(detail.table_name) ?? "other";
  const name = detail.record_name?.trim() ? capitalizeWords(detail.record_name.trim()) : null;
  const staff = detail.staff_name?.trim() || null;

  if (detail.table_name === "sales") {
    const items = Number(detail.item_count ?? 0);
    return {
      title: detail.amount != null ? `Sale · ${formatMoney(Number(detail.amount))}` : `Sale · ${detail.record_name ?? detail.record_id.slice(0, 8)}`,
      detail: [items > 0 ? `${items} item${items === 1 ? "" : "s"}` : null, staff].filter((v): v is string => !!v),
      icon,
    };
  }

  if (detail.table_name === "stock_movements") {
    const qty = Number(detail.quantity ?? 0);
    return {
      title: name ? `${movementTitle(detail)} · ${name}` : movementTitle(detail),
      detail: [qty ? `${Math.abs(qty)} ${qty > 0 ? "added" : "removed"}` : null, staff].filter((v): v is string => !!v),
      icon,
    };
  }

  const action = sentence(actionPhrase(detail.table_name, detail.operation));
  return {
    title: name ? `${action} · ${name}` : `${action} · ${detail.record_id.slice(0, 8)}`,
    detail: staff ? [staff] : [],
    icon,
  };
}

/** Today's changes by clock time, older ones by age; exact time lives in Details. */
export function savedWhen(
  createdAt: string | null,
  now: number,
  formatTime: (iso: string) => string,
  formatAge: (iso: string) => string,
): string | null {
  if (!createdAt) return null;
  const at = new Date(createdAt);
  if (Number.isNaN(at.getTime())) return null;
  const today = new Date(now);
  return at.toDateString() === today.toDateString() ? formatTime(createdAt) : `${formatAge(createdAt)} ago`;
}

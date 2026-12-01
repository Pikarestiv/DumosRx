import type { AuditItem } from "./stock-audits";
import { isAuditItemCounted } from "./audit-derivations";

export function hasAuditSyncConflict(item: AuditItem): boolean {
  return item.syncConflictPreviousQty !== undefined && !item.isDeleted && isAuditItemCounted(item);
}

export function selectAuditSyncConflicts(items: AuditItem[]): AuditItem[] {
  return items.filter(hasAuditSyncConflict);
}

export function confirmAuditSyncConflict(items: AuditItem[], id: string): AuditItem[] {
  return items.map((item) =>
    item.id === id ? { ...item, syncConflictPreviousQty: undefined } : item,
  );
}

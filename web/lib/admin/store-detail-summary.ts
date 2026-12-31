import { formatDateSafe } from "@/lib/utils/date-utils";
import type { AdminStoreDetail } from "@/lib/types/admin-store-detail";
import type { AdminStoreSummary } from "@/lib/types/admin";

export function toSummary(store: AdminStoreDetail): AdminStoreSummary {
  const status = store.operating_status;
  return {
    id: store.id,
    name: store.name,
    owner: store.owner?.name ?? "—",
    email: store.owner?.email ?? undefined,
    owner_id: store.owner?.id ?? null,
    owner_has_email: store.owner ? Boolean(store.owner.email) : undefined,
    owner_phone: store.owner?.phone ?? null,
    owner_whatsapp: store.owner_whatsapp ?? null,
    plan: store.subscription?.plan ?? "—",
    on_trial: store.on_trial,
    subscription: store.plan_summary ? { ...store.plan_summary, overdue_days: null } : undefined,
    currency: store.currency,
    owner_store_count: store.owner_store_count,
    status: store.status,
    date: store.created_at ?? "",
    revenue: store.revenue,
    is_demo: store.is_demo,
    device_id: store.sync?.device_id ?? null,
    is_archived: store.is_archived,
    archived_at: store.archived_at,
    location: store.location,
    account_manager: store.account_manager
      ? { id: store.account_manager.id, name: store.account_manager.name }
      : null,
    account_manager_is_explicit: store.account_manager_is_explicit,
    operating_status: status ? { ...status, display_label: status.label, needs_rank: 0 } : null,
  };
}

export function storeSubtitle(store: AdminStoreDetail): { place: string; since: string | null } {
  const owner = [store.owner?.name, store.owner?.phone].filter(Boolean).join(", ");
  const place = [store.location, owner].filter(Boolean).join(" · ");
  const date = formatDateSafe(store.registered_at ?? store.created_at, "dd/MM/yyyy", "");
  return { place, since: date ? `With us since ${date}` : null };
}

export const isSuspended = (store: { status?: string | null }) => store.status?.toLowerCase() === "suspended";

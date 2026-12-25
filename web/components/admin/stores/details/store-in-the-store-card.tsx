import type { AdminStoreDetail } from "@/lib/types/admin-store-detail";
import { InfoRow, SectionCard } from "./store-page-primitives";

const lastAndAll = (last: number, all: number) => ({ value: `${last.toLocaleString()} in the last 30 days`, aside: `${all.toLocaleString()} in all` });

export function StoreInTheStoreCard({ store }: { store: AdminStoreDetail }) {
  const inventory = store.operational_metrics.inventory;
  const activity = store.operational_metrics.stock_activity;
  const counts = lastAndAll(activity.audits_last_window, activity.audits);
  const adjustments = activity.adjustments == null ? null : lastAndAll(activity.adjustments_last_window ?? 0, activity.adjustments);

  return (
    <SectionCard title="In the store">
      <dl>
        <InfoRow label="Products">
          {inventory.products.toLocaleString()} in {inventory.categories.toLocaleString()} {inventory.categories === 1 ? "category" : "categories"}
        </InfoRow>
        <InfoRow label="Customers">{inventory.customers.toLocaleString()}</InfoRow>
        <InfoRow label="Suppliers">{inventory.suppliers.toLocaleString()}</InfoRow>
        <InfoRow label="Stock counts" aside={counts.aside}>
          {counts.value}
        </InfoRow>
        {adjustments && (
          <InfoRow label="Adjustments" aside={adjustments.aside}>
            {adjustments.value}
          </InfoRow>
        )}
      </dl>
    </SectionCard>
  );
}

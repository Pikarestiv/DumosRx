import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  STORE_LIST_PLANS,
  STORE_LIST_SORTS,
  STORE_LIST_STATUSES,
  type StoreListFilters,
  type StoreListPlan,
  type StoreListSort,
  type StoreListStatus,
} from "@/lib/admin/store-list-filters";
import type { AccountManagerCandidate } from "@/lib/api/admin-hooks-stores";

const ANY = "any";
const NOBODY = "none";

const STATUS_LABELS = new Map<StoreListStatus, string>([
  ["sync_failing", "Sync failing"],
  ["offline", "Offline"],
  ["setting_up", "Setting up"],
  ["quiet", "Quiet"],
  ["selling", "Selling"],
  ["suspended", "Suspended"],
]);

const PLAN_LABELS = new Map<StoreListPlan, string>([
  ["starter", "Starter"],
  ["pro", "Pro"],
  ["enterprise", "Enterprise"],
]);

const SORT_LABELS = new Map<StoreListSort, string>([
  ["needs_you", "Needs you first"],
  ["created_at", "Newest"],
  ["name", "Name"],
]);

type FilterPatch = Partial<Omit<StoreListFilters, "page">>;

interface StoreListFilterSelectsProps {
  filters: StoreListFilters;
  statusCounts: Record<string, number> | undefined;
  managers: AccountManagerCandidate[] | null;
  onChange: (patch: FilterPatch) => void;
  triggerClassName?: string;
}

export function StoreListFilterSelects({ filters, statusCounts, managers, onChange, triggerClassName }: StoreListFilterSelectsProps) {
  return (
    <>
      <Select
        value={filters.status}
        onValueChange={(value) => onChange({ status: STORE_LIST_STATUSES.find((s) => s === value) ?? "" })}
      >
        <SelectTrigger aria-label="Status" className={cn("w-full sm:w-auto", triggerClassName)}>
          <SelectValue placeholder="Status" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ANY}>All statuses</SelectItem>
          {STORE_LIST_STATUSES.map((status) => {
            const count = statusCounts?.[status];
            return (
              <SelectItem key={status} value={status}>
                {STATUS_LABELS.get(status)}
                {count === undefined ? "" : ` (${count.toLocaleString()})`}
              </SelectItem>
            );
          })}
        </SelectContent>
      </Select>
      <Select value={filters.plan} onValueChange={(value) => onChange({ plan: STORE_LIST_PLANS.find((p) => p === value) ?? "" })}>
        <SelectTrigger aria-label="Plan" className={cn("w-full sm:w-auto", triggerClassName)}>
          <SelectValue placeholder="Plan" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ANY}>All plans</SelectItem>
          {STORE_LIST_PLANS.map((plan) => (
            <SelectItem key={plan} value={plan}>
              {PLAN_LABELS.get(plan)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {managers && (
        <Select value={filters.manager} onValueChange={(value) => onChange({ manager: value === ANY ? "" : value })}>
          <SelectTrigger aria-label="Looked after by" className={cn("w-full sm:w-auto", triggerClassName)}>
            <SelectValue placeholder="Looked after by" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY}>Anyone</SelectItem>
            <SelectItem value={NOBODY}>Nobody</SelectItem>
            {managers.map((manager) => (
              <SelectItem key={manager.id} value={manager.id}>
                {manager.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </>
  );
}

export function StoreListSortSelect({ value, onChange, className }: { value: StoreListSort; onChange: (sort: StoreListSort) => void; className?: string }) {
  return (
    <Select value={value} onValueChange={(next) => onChange(STORE_LIST_SORTS.find((s) => s === next) ?? "needs_you")}>
      <SelectTrigger aria-label="Sort" className={cn("w-full sm:w-44", className)}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {STORE_LIST_SORTS.map((sort) => (
          <SelectItem key={sort} value={sort}>
            {SORT_LABELS.get(sort)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

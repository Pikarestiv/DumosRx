import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { AdminUserCounts, AdminUserSignedIn } from "@/lib/types/admin";

const FILTERS: Array<{ value: AdminUserSignedIn; label: string; count: keyof AdminUserCounts }> = [
  { value: "", label: "Everyone", count: "everyone" },
  { value: "never", label: "Never signed in", count: "never" },
  { value: "stale_30d", label: "Not in 30 days", count: "stale_30d" },
];

interface OwnerListToolbarProps {
  search: string;
  onSearchChange: (value: string) => void;
  signedIn: AdminUserSignedIn;
  onSignedInChange: (value: AdminUserSignedIn) => void;
  counts: AdminUserCounts | undefined;
}

export function OwnerListToolbar({ search, onSearchChange, signedIn, onSignedInChange, counts }: OwnerListToolbarProps) {
  return (
    <div className="flex flex-col gap-3 border-b border-slate-200 p-4 md:flex-row md:items-center dark:border-slate-800">
      <div className="relative min-w-0 flex-1 md:max-w-md">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
        <Input
          type="search"
          aria-label="Search owners"
          placeholder="Name, phone, email or store"
          className="h-11 pl-10"
          maxLength={100}
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
        />
      </div>
      <div role="radiogroup" aria-label="Signed in" className="flex w-fit max-w-full overflow-x-auto rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
        {FILTERS.map((filter) => {
          const count = counts?.[filter.count];
          const active = filter.value === signedIn;
          return (
            <button
              key={filter.label}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onSignedInChange(filter.value)}
              className={cn(
                "min-h-11 whitespace-nowrap rounded-lg px-3 text-sm font-medium text-slate-600 dark:text-slate-300",
                active && "bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white",
              )}
            >
              {filter.label}
              {count != null && ` ${count.toLocaleString()}`}
            </button>
          );
        })}
      </div>
    </div>
  );
}

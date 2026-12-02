import { useDisplayName } from "@/lib/hooks/use-uppercase-display";
import { UNCATEGORIZED_CATEGORY_VALUE, UNCATEGORIZED_CATEGORY_LABEL } from "@/lib/constants/categories";
import type { FilterPillOption } from "@/components/ui/filter-pill";

export function useCategoryFilterOptions(categories: string[]): FilterPillOption[] {
  const displayName = useDisplayName();
  return categories.map((c) => ({
    value: c,
    label: c === "all" ? "All" : displayName(c === UNCATEGORIZED_CATEGORY_VALUE ? UNCATEGORIZED_CATEGORY_LABEL : c),
  }));
}

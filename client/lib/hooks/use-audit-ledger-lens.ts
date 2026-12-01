import { useMemo, useState } from "react";
import type { AuditItem } from "@/components/stock-batch/stock-audits";
import {
  ALL_AUDIT_CATEGORIES,
  ALL_AUDIT_LOCATIONS,
  AUDIT_SORT_ACCESSORS,
  buildAuditCategoryOptions,
  buildAuditLocationOptions,
  matchesAuditStatus,
  selectAuditCategoryItems,
  selectAuditLocationItems,
  selectAuditStatusItems,
  type AuditCountStatus,
  type AuditLens,
} from "@/components/stock-batch/audit-derivations";
import { genericFuzzySearch } from "@/lib/utils/search";
import { useSortableData } from "./use-sortable-data";

export function useAuditLedgerLens(items: AuditItem[]) {
  const [selectedCategory, setSelectedCategory] = useState(ALL_AUDIT_CATEGORIES);
  const [selectedLocation, setSelectedLocation] = useState(ALL_AUDIT_LOCATIONS);
  const [search, setSearch] = useState("");
  const [countStatus, setCountStatus] = useState<AuditCountStatus>("all");

  const lens = useMemo<AuditLens>(
    () => ({
      category: selectedCategory,
      location: selectedLocation,
      status: countStatus,
      search,
    }),
    [selectedCategory, selectedLocation, countStatus, search],
  );

  const categories = useMemo(() => buildAuditCategoryOptions(items), [items]);
  const locations = useMemo(() => buildAuditLocationOptions(items), [items]);

  const categoryItems = useMemo(
    () => selectAuditCategoryItems(items, selectedCategory),
    [items, selectedCategory],
  );

  const locationItems = useMemo(
    () => selectAuditLocationItems(categoryItems, selectedLocation),
    [categoryItems, selectedLocation],
  );

  const lensKey = `${countStatus}|${selectedCategory}|${selectedLocation}|${search}`;
  const [stickyRows, setStickyRows] = useState<{
    key: string;
    ids: Set<string>;
  }>({ key: lensKey, ids: new Set() });
  if (stickyRows.key !== lensKey) {
    setStickyRows({
      key: lensKey,
      ids: new Set(selectAuditStatusItems(items, countStatus).map((i) => i.id)),
    });
  }
  const stickyRowIds = stickyRows.ids;

  const statusItems = useMemo(
    () =>
      countStatus === "all"
        ? locationItems
        : locationItems.filter(
            (item) =>
              stickyRowIds.has(item.id) || matchesAuditStatus(item, countStatus),
          ),
    [locationItems, countStatus, stickyRowIds],
  );

  const filteredList = useMemo(
    () => genericFuzzySearch(search, statusItems, ["name", "sku", "barcode"]).results,
    [search, statusItems],
  );

  const { sortKey, direction, toggleSort, sortedData } = useSortableData(
    filteredList,
    AUDIT_SORT_ACCESSORS,
  );

  const exportItems = useMemo(
    () => sortedData.filter((item) => matchesAuditStatus(item, countStatus)),
    [sortedData, countStatus],
  );

  const resetLens = () => {
    setSelectedCategory(ALL_AUDIT_CATEGORIES);
    setSelectedLocation(ALL_AUDIT_LOCATIONS);
    setCountStatus("all");
    setSearch("");
  };

  return {
    lens,
    selectedCategory,
    setSelectedCategory,
    selectedLocation,
    setSelectedLocation,
    search,
    setSearch,
    countStatus,
    setCountStatus,
    resetLens,
    categories,
    locations,
    visibleItems: sortedData,
    sort: { sortKey, direction, toggleSort },
    exportItems,
  };
}

import { Eye, EyeOff, ScanBarcode, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { SearchClearButton } from "@/components/ui/search-input";
import { FilterPill } from "@/components/ui/filter-pill";
import {
  ALL_AUDIT_CATEGORIES,
  ALL_AUDIT_LOCATIONS,
  type AuditCountStatus,
} from "./audit-derivations";

interface AuditLedgerToolbarProps {
  categories: { id: string; label: string; count: number }[];
  selectedCategory: string;
  setSelectedCategory: (category: string) => void;
  locations: { id: string; label: string; count: number }[];
  selectedLocation: string;
  setSelectedLocation?: (location: string) => void;
  countStatus: AuditCountStatus;
  setCountStatus: (status: AuditCountStatus) => void;
  blindCount: boolean;
  onToggleBlindCount: () => void;
  search: string;
  setSearch: (val: string) => void;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  onScanCode: (code: string) => boolean;
  onOpenCameraScanner: () => void;
  editingLocked: boolean;
}

export function AuditLedgerToolbar({
  categories,
  selectedCategory,
  setSelectedCategory,
  locations,
  selectedLocation,
  setSelectedLocation,
  countStatus,
  setCountStatus,
  blindCount,
  onToggleBlindCount,
  search,
  setSearch,
  searchInputRef,
  onScanCode,
  onOpenCameraScanner,
  editingLocked,
}: AuditLedgerToolbarProps) {
  const countFilterOptions = blindCount
    ? [
        { value: "all", label: "All Items" },
        { value: "counted", label: "Counted" },
        { value: "uncounted", label: "Not Counted" },
      ]
    : [
        { value: "all", label: "All Items" },
        { value: "counted", label: "Counted" },
        { value: "uncounted", label: "Not Counted" },
        { value: "differences", label: "Qty Differences" },
      ];

  return (
    <div className="flex items-center gap-2 flex-wrap mb-4">
      <FilterPill
        label="Category"
        value={selectedCategory}
        onValueChange={setSelectedCategory}
        allValue={ALL_AUDIT_CATEGORIES}
        options={[
          { value: ALL_AUDIT_CATEGORIES, label: "All Categories" },
          ...categories.map((c) => ({
            value: c.id,
            label: `${c.label} (${c.count})`,
          })),
        ]}
      />
      {locations.length > 0 && setSelectedLocation && (
        <FilterPill
          label="Location"
          value={selectedLocation}
          onValueChange={setSelectedLocation}
          allValue={ALL_AUDIT_LOCATIONS}
          options={[
            { value: ALL_AUDIT_LOCATIONS, label: "All Locations" },
            ...locations.map((loc) => ({
              value: loc.id,
              label: `${loc.label} (${loc.count})`,
            })),
          ]}
        />
      )}
      <FilterPill
        label="Count"
        value={countStatus}
        onValueChange={(value) => setCountStatus(value as AuditCountStatus)}
        allValue="all"
        options={countFilterOptions}
      />
      <Button
        type="button"
        variant={blindCount ? "default" : "outline"}
        size="sm"
        aria-pressed={blindCount}
        onClick={onToggleBlindCount}
        className="h-9 gap-1.5 text-[12.5px]"
      >
        {blindCount ? (
          <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        Blind Count
      </Button>
      <div className="relative flex-1 min-w-[160px] flex items-center gap-1.5">
        <div className="relative flex-1">
          <Search
            className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none"
            aria-hidden="true"
          />
          <Input
            ref={searchInputRef}
            placeholder="Search name, SKU, or scan barcode"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && search.trim().length >= 3) {
                if (onScanCode(search.trim())) {
                  e.preventDefault();
                  setSearch("");
                }
              }
            }}
            className={`pl-9 ${search ? "pr-8" : ""} h-9 text-[13px]`}
          />
          {search && <SearchClearButton onClick={() => setSearch("")} />}
        </div>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label="Scan barcode to jump to item"
          disabled={editingLocked}
          onClick={onOpenCameraScanner}
          className="h-9 w-9 shrink-0"
        >
          <ScanBarcode className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

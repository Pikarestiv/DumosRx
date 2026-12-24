"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useDebounce } from "@/hooks/use-debounce";
import { useAdminCatalogList } from "@/lib/hooks/use-admin-catalog";
import { CATALOG_DEFAULT_PAGE_SIZE, normalizeCatalogSearch } from "@/lib/catalog-filters";
import type { CatalogFilters } from "@/lib/types/admin-catalog";
import type { MergeSide } from "./merge-dialog";

const MAX_CHOICES = 8;
const SEARCH_DEBOUNCE_MS = 300;

interface MergeIntoPickerProps {
  excludeId: string;
  onPick: (side: MergeSide) => void;
  onClose: () => void;
}

export function MergeIntoPicker({ excludeId, onPick, onClose }: MergeIntoPickerProps) {
  const [term, setTerm] = useState("");
  const search = normalizeCatalogSearch(useDebounce(term, SEARCH_DEBOUNCE_MS));
  const filters: CatalogFilters = { search, missing: "", status: "active", source: "", page: 1, perPage: CATALOG_DEFAULT_PAGE_SIZE };
  const list = useAdminCatalogList(filters);
  const choices = (list.data?.data ?? []).filter((row) => row.id !== excludeId).slice(0, MAX_CHOICES);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="bg-background/95 backdrop-blur-sm border shadow-sm">
        <DialogHeader>
          <DialogTitle>Merge into another family</DialogTitle>
          <DialogDescription>Search for the family this one should be merged with.</DialogDescription>
        </DialogHeader>
        <Input aria-label="Search families" placeholder="Search families" maxLength={100} value={term} onChange={(event) => setTerm(event.target.value)} />
        <ul className="space-y-2">
          {choices.map((row) => (
            <li key={row.id}>
              <Button variant="outline" className="w-full justify-start" onClick={() => onPick({ id: row.id, label: row.brand ?? "Unnamed product" })}>
                {row.brand ?? "Unnamed product"}
                <span className="ml-2 text-xs text-slate-500">{[row.strength, row.dosage_form].filter(Boolean).join(" · ")}</span>
              </Button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CATALOG_FIELDS } from "@/lib/types/admin-catalog";
import type { CatalogFamilyRow } from "@/lib/types/admin-catalog";
import { AvgPrice } from "./price-cells";
import { ProvenanceChip } from "./provenance-chip";

const FIELD_LABELS = new Map<string, string>([
  ["brand", "Name"],
  ["generic_name", "Ingredient"],
  ["strength", "Strength"],
  ["dosage_form", "Form"],
  ["manufacturer", "Maker"],
  ["category", "Category"],
]);

const detailLine = (row: CatalogFamilyRow) =>
  [row.generic_name, row.strength, row.dosage_form, row.manufacturer].filter(Boolean).join(" · ");

function Chips({ row }: { row: CatalogFamilyRow }) {
  const shown = CATALOG_FIELDS.filter((field) => row.provenance[field]);
  const shared = new Set(shown.map((field) => row.provenance[field]));
  const [only] = shared;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1">
      {shown.length > 1 && shared.size === 1 ? (
        <ProvenanceChip source={only} prefix="All from " />
      ) : (
        shown.map((field) => (
          <span key={field} className="inline-flex items-center gap-1 text-[10px] text-slate-500 dark:text-slate-400">
            {FIELD_LABELS.get(field)}
            <ProvenanceChip source={row.provenance[field]} />
          </span>
        ))
      )}
      {row.needs_review && (
        <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-300">
          Needs review
        </Badge>
      )}
    </div>
  );
}

function StatusChip({ status }: { status: string }) {
  const archived = status === "archived";
  return (
    <Badge
      variant="outline"
      className={archived ? "border-slate-300 text-slate-500 dark:border-slate-700" : "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"}
    >
      {archived ? "Archived" : "Active"}
    </Badge>
  );
}

interface CatalogTableProps {
  rows: CatalogFamilyRow[];
  onOpen: (id: string) => void;
  selected: ReadonlyMap<string, string>;
  onToggle: (row: CatalogFamilyRow) => void;
}

function SelectBox({ row, selected, onToggle }: { row: CatalogFamilyRow; selected: boolean; onToggle: (row: CatalogFamilyRow) => void }) {
  return (
    <Checkbox aria-label={`Select ${row.brand ?? "Unnamed product"}`} checked={selected} onCheckedChange={() => onToggle(row)} />
  );
}

export function CatalogTable({ rows, onOpen, selected, onToggle }: CatalogTableProps) {
  return (
    <>
      <div className="hidden lg:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10" />
              <TableHead>Product</TableHead>
              <TableHead>Category</TableHead>
              <TableHead className="text-right">Variants</TableHead>
              <TableHead className="text-right">Stores</TableHead>
              <TableHead>Avg price</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow
                key={row.id}
                tabIndex={0}
                aria-label={`Open ${row.brand ?? "Unnamed product"}`}
                className="cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                onClick={() => onOpen(row.id)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onOpen(row.id);
                  }
                }}
              >
                <TableCell
                  onClick={(event) => event.stopPropagation()}
                  onKeyDown={(event) => event.stopPropagation()}
                >
                  <SelectBox row={row} selected={selected.has(row.id)} onToggle={onToggle} />
                </TableCell>
                <TableCell>
                  <p className="font-bold text-slate-900 dark:text-white">{row.brand ?? "Unnamed product"}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{detailLine(row)}</p>
                  <Chips row={row} />
                </TableCell>
                <TableCell>{row.category}</TableCell>
                <TableCell className="text-right tabular-nums">{row.variant_count}</TableCell>
                <TableCell className="text-right tabular-nums">{row.store_count}</TableCell>
                <TableCell>
                  <AvgPrice price={row.price} storeCount={row.store_count} />
                </TableCell>
                <TableCell>
                  <StatusChip status={row.status} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ul className="divide-y divide-slate-100 dark:divide-slate-800 lg:hidden">
        {rows.map((row) => (
          <li key={row.id} className="flex items-start gap-3 pl-4">
            <div className="pt-4">
              <SelectBox row={row} selected={selected.has(row.id)} onToggle={onToggle} />
            </div>
            <button type="button" className="w-full p-4 text-left" onClick={() => onOpen(row.id)}>
              <div className="flex items-start justify-between gap-3">
                <p className="font-bold text-slate-900 dark:text-white">{row.brand ?? "Unnamed product"}</p>
                <StatusChip status={row.status} />
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">{detailLine(row)}</p>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                {row.category} · {row.variant_count} variants · {row.store_count} stores
              </p>
              {row.price.length > 0 && (
                <div className="mt-1">
                  <AvgPrice price={row.price} storeCount={row.store_count} />
                </div>
              )}
              <Chips row={row} />
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

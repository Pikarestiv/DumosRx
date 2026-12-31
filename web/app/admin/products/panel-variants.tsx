import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { CatalogMergedVariant, CatalogVariant } from "@/lib/types/admin-catalog";
import { MergedVariantRow } from "./merged-variant-row";
import { VariantRowActions } from "./variant-row-actions";

interface PanelVariantsProps {
  variants: CatalogVariant[];
  canManage: boolean;
  selected: ReadonlySet<string>;
  onToggle: (id: string) => void;
  onEdit: (variant: CatalogVariant) => void;
  merged: CatalogMergedVariant[];
}

export const variantLabel = (variant: CatalogVariant) => variant.pack_size ?? variant.barcode ?? "Variant";

export function PanelVariants({ variants, canManage, selected, onToggle, onEdit, merged }: PanelVariantsProps) {
  return (
    <div className="space-y-4">
      {variants.length === 0 ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">No variants yet.</p>
      ) : (
        <VariantTable variants={variants} canManage={canManage} selected={selected} onToggle={onToggle} onEdit={onEdit} />
      )}
      {canManage && merged.some((entry) => entry.merge_decision_id) && (
        <ul aria-label="Merged variants" className="space-y-1">
          {merged.map((entry) => (
            <MergedVariantRow key={entry.id} entry={entry} />
          ))}
        </ul>
      )}
    </div>
  );
}

function VariantTable({ variants, canManage, selected, onToggle, onEdit }: Omit<PanelVariantsProps, "merged">) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {canManage && <TableHead className="w-8" />}
          <TableHead>Pack size</TableHead>
          <TableHead>Barcode</TableHead>
          <TableHead>NAFDAC number</TableHead>
          <TableHead>Status</TableHead>
          <TableHead className="text-right">Stores</TableHead>
          {canManage && <TableHead className="w-40" />}
        </TableRow>
      </TableHeader>
      <TableBody>
        {variants.map((variant) => (
          <TableRow key={variant.id}>
            {canManage && (
              <TableCell>
                <Checkbox
                  aria-label={`Select variant ${variantLabel(variant)}`}
                  checked={selected.has(variant.id)}
                  onCheckedChange={() => onToggle(variant.id)}
                />
              </TableCell>
            )}
            <TableCell>{variant.pack_size ?? "—"}</TableCell>
            <TableCell className="tabular-nums">{variant.barcode ?? "—"}</TableCell>
            <TableCell>{variant.nafdac_number ?? "—"}</TableCell>
            <TableCell>
              <Badge variant="outline">{variant.status === "archived" ? "Archived" : "Active"}</Badge>
            </TableCell>
            <TableCell className="text-right tabular-nums">{variant.store_count}</TableCell>
            {canManage && (
              <TableCell>
                <VariantRowActions variant={variant} label={variantLabel(variant)} onEdit={onEdit} />
              </TableCell>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

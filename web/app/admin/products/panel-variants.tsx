import { Pencil } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { CatalogVariant } from "@/lib/types/admin-catalog";

interface PanelVariantsProps {
  variants: CatalogVariant[];
  canManage: boolean;
  selected: ReadonlySet<string>;
  onToggle: (id: string) => void;
  onEdit: (variant: CatalogVariant) => void;
}

export const variantLabel = (variant: CatalogVariant) => variant.pack_size ?? variant.barcode ?? "Variant";

export function PanelVariants({ variants, canManage, selected, onToggle, onEdit }: PanelVariantsProps) {
  if (variants.length === 0) {
    return <p className="text-sm text-slate-500 dark:text-slate-400">No variants yet.</p>;
  }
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
          {canManage && <TableHead className="w-10" />}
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
                <Button size="icon" variant="ghost" aria-label={`Edit variant ${variantLabel(variant)}`} onClick={() => onEdit(variant)}>
                  <Pencil className="h-4 w-4" />
                </Button>
              </TableCell>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

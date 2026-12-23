"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdminCatalogDetail } from "@/lib/hooks/use-admin-catalog";
import { checkIsSuperAdmin, useAdminAuthStore } from "@/lib/store/use-admin-auth-store";
import { FAMILY_EDIT_FIELDS } from "@/lib/catalog-edit";
import type { CatalogFamilyDetail, CatalogVariant } from "@/lib/types/admin-catalog";
import { EditDialog } from "./edit-dialog";
import { PanelActions } from "./panel-actions";
import { PanelFields } from "./panel-fields";
import { PanelStores } from "./panel-stores";
import { PanelVariants } from "./panel-variants";
import { ProvenanceChip } from "./provenance-chip";

interface ProductPanelProps {
  familyId: string;
  onClose: () => void;
  onOpenFamily: (id: string) => void;
}

type Editing = { target: "families"; id: string } | { target: "variants"; id: string; variant: CatalogVariant };

const familyInitial = (detail: CatalogFamilyDetail) =>
  Object.fromEntries(FAMILY_EDIT_FIELDS.map((field) => [field, detail.fields[field]?.value ?? null]));

function Banner({ detail, onOpenFamily }: { detail: CatalogFamilyDetail; onOpenFamily: (id: string) => void }) {
  const survivorId = detail.survivor_id ?? detail.merged_into_id;
  if (survivorId) {
    return (
      <div role="status" className="rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200">
        This family was merged into another one.{" "}
        <Button variant="link" className="h-auto p-0" onClick={() => onOpenFamily(survivorId)}>
          Open the surviving family
        </Button>
      </div>
    );
  }
  if (detail.status === "archived") {
    return (
      <div role="status" className="rounded-2xl border border-slate-300 bg-slate-50 p-3 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
        This family is archived and hidden from the active catalog.
      </div>
    );
  }
  return null;
}

export function ProductPanel({ familyId, onClose, onOpenFamily }: ProductPanelProps) {
  const user = useAdminAuthStore((state) => state.user);
  const canManage = checkIsSuperAdmin(user?.role);
  const query = useAdminCatalogDetail(familyId);
  const detail = query.data;
  const [editing, setEditing] = useState<Editing | null>(null);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set());
  const name = detail?.fields.brand?.value ?? "Product";
  const selectedVariants = (detail?.variants ?? []).filter((variant) => selectedIds.has(variant.id));

  const toggle = (id: string) =>
    setSelectedIds((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        data-testid="product-panel"
        className="w-full max-w-none gap-0 overflow-y-auto bg-white p-0 dark:bg-slate-900 sm:max-w-none lg:max-w-2xl"
      >
        <SheetHeader className="border-b border-slate-100 p-6 dark:border-slate-800">
          <SheetTitle className="font-serif text-2xl font-extrabold text-slate-900 dark:text-white">{name}</SheetTitle>
          <SheetDescription className="flex flex-wrap items-center gap-2">
            Product family
            {detail && <ProvenanceChip source={detail.fields.brand?.source ?? null} />}
            {detail && <Badge variant="outline">{detail.status === "archived" ? "Archived" : detail.status === "active" ? "Active" : "Merged"}</Badge>}
          </SheetDescription>
        </SheetHeader>
        <div className="space-y-6 p-6">
          {query.isLoading && <Skeleton className="h-40 w-full bg-slate-200/60 dark:bg-slate-800/60" />}
          {query.isError && (
            <p role="alert" className="font-bold text-amber-700 dark:text-amber-300">
              This product could not be loaded. Try again.
            </p>
          )}
          {detail && (
            <>
              <Banner detail={detail} onOpenFamily={onOpenFamily} />
              {canManage && (
                <PanelActions
                  detail={detail}
                  name={name}
                  selectedVariants={selectedVariants}
                  onEdit={() => setEditing({ target: "families", id: detail.id })}
                  onMerged={() => setSelectedIds(new Set())}
                />
              )}
              <section aria-label="Product details">
                <PanelFields fields={detail.fields} />
              </section>
              <section aria-label="Variants" className="space-y-2">
                <h3 className="font-serif text-lg font-bold text-slate-900 dark:text-white">Variants</h3>
                <PanelVariants
                  variants={detail.variants}
                  canManage={canManage}
                  selected={selectedIds}
                  onToggle={toggle}
                  onEdit={(variant) => setEditing({ target: "variants", id: variant.id, variant })}
                />
              </section>
              <section aria-label="Stores" className="space-y-2">
                <h3 className="font-serif text-lg font-bold text-slate-900 dark:text-white">Stores</h3>
                <PanelStores storeCount={detail.store_count} differences={detail.store_differences} />
              </section>
              {editing && (
                <EditDialog
                  key={`${editing.target}-${editing.id}`}
                  target={editing.target}
                  id={editing.id}
                  title={editing.target === "families" ? `Edit ${name}` : "Edit variant"}
                  initial={editing.target === "families" ? familyInitial(detail) : { pack_size: editing.variant.pack_size, barcode: editing.variant.barcode, nafdac_number: editing.variant.nafdac_number }}
                  onClose={() => setEditing(null)}
                />
              )}
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

"use client";

import { useState } from "react";
import { toast } from "sonner";
import { SettingsCard } from "@/components/settings/shared/settings-card";
import { RowActions } from "@/components/settings/shared/row-actions";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useUppercaseDisplayClass } from "@/lib/hooks/use-uppercase-display";
import { useServiceCategories, useServiceCategoryMutations } from "@/lib/hooks/use-service-categories";
import { pluralize } from "@/lib/utils";

export function ServiceCategoriesCard() {
  const capsClass = useUppercaseDisplayClass();
  const categories = useServiceCategories();
  const { rename, remove } = useServiceCategoryMutations();
  const [editing, setEditing] = useState<{ from: string; to: string } | null>(null);
  const [pendingRemove, setPendingRemove] = useState<{ name: string; count: number } | null>(null);

  const commitRename = () => {
    if (!editing) return;
    const to = editing.to.trim();
    if (!to || to === editing.from) {
      setEditing(null);
      return;
    }
    rename.mutate(
      { from: editing.from, to },
      {
        onSuccess: () => setEditing(null),
        onError: () => toast.error("Failed to rename category"),
      },
    );
  };

  return (
    <>
      <SettingsCard
        title="Service categories"
        description="Categories come from your services: add one when you create or edit a service. Renaming changes it on every service that uses it; removing one leaves those services uncategorised."
      >
          {categories.length === 0 && (
            <p className="px-5 py-6 text-sm text-muted-foreground sm:px-6">
              No categories yet. Add one when you create or edit a service.
            </p>
          )}
          {categories.map((category) => (
            <div key={category.name} className="flex items-center gap-2 px-5 py-3 sm:px-6">
              {editing?.from === category.name ? (
                <>
                  <Input
                    autoFocus
                    aria-label={`New name for ${category.name}`}
                    value={editing.to}
                    onChange={(e) => setEditing({ ...editing, to: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commitRename();
                      if (e.key === "Escape") setEditing(null);
                    }}
                    className={`h-9 flex-1 ${capsClass}`}
                  />
                  <Button type="button" variant="outline" onClick={() => setEditing(null)}>
                    Cancel
                  </Button>
                  <Button type="button" onClick={commitRename} disabled={rename.isPending}>
                    Save
                  </Button>
                </>
              ) : (
                <>
                  <div className="min-w-0 flex-1">
                    <p className={`truncate text-[13px] font-medium ${capsClass}`}>{category.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {category.count} {pluralize(category.count, "service")}
                    </p>
                  </div>
                  <RowActions
                    name={category.name}
                    onEdit={() => setEditing({ from: category.name, to: category.name })}
                    menu={[{ label: "Remove", destructive: true, onSelect: () => setPendingRemove(category) }]}
                  />
                </>
              )}
            </div>
          ))}
      </SettingsCard>

      <ConfirmDialog
        open={!!pendingRemove}
        onOpenChange={(next) => !next && setPendingRemove(null)}
        title="Remove category?"
        description={
          pendingRemove
            ? `${pendingRemove.count} ${pluralize(pendingRemove.count, "service")} use "${pendingRemove.name}". They will show as Uncategorized until you give them a new category.`
            : ""
        }
        confirmLabel="Remove"
        variant="destructive"
        onConfirm={() => {
          if (!pendingRemove) return;
          remove.mutate(pendingRemove.name, { onError: () => toast.error("Failed to remove category") });
        }}
      />
    </>
  );
}

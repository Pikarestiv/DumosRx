"use client";

import { useMemo, useState } from "react";
import { Check, ChevronDown, ChevronRight, Minus } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { PERMISSION_CATALOG } from "@/lib/constants/permissions";
import { categoryLabel, permissionLabel } from "./role-labels";

export function permissionCategories() {
  const map = new Map<string, typeof PERMISSION_CATALOG>();
  for (const entry of PERMISSION_CATALOG) {
    map.set(entry.category, [...(map.get(entry.category) ?? []), entry]);
  }
  return Array.from(map.entries());
}

export function categorySummary(keys: string[], granted: ReadonlySet<string>) {
  const allowed = keys.filter((key) => granted.has(key)).length;
  if (allowed === keys.length) return "All allowed";
  if (allowed === 0) return "None allowed";
  return `${allowed} of ${keys.length} allowed`;
}

interface RolePermissionGroupsProps {
  granted: ReadonlySet<string>;
  isEditing: boolean;
  isLocked: (key: string) => boolean;
  onToggle: (key: string, allowed: boolean) => void;
}

export function RolePermissionGroups({ granted, isEditing, isLocked, onToggle }: RolePermissionGroupsProps) {
  const categories = useMemo(permissionCategories, []);
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(categories.slice(0, 1).map(([c]) => c)));

  return (
    <div className="divide-y divide-slate-100 dark:divide-slate-800">
      {categories.map(([category, entries]) => {
        const isOpen = open.has(category);
        const summary = categorySummary(entries.map((e) => e.key), granted);
        return (
          <section key={category}>
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() =>
                setOpen((current) => {
                  const next = new Set(current);
                  if (isOpen) next.delete(category);
                  else next.add(category);
                  return next;
                })
              }
              className="flex w-full cursor-pointer items-center gap-3 px-5 py-4 text-left hover:bg-slate-50 sm:px-6 dark:hover:bg-slate-800/50"
            >
              {isOpen ? <ChevronDown className="h-4 w-4 shrink-0" /> : <ChevronRight className="h-4 w-4 shrink-0" />}
              <span className="flex-1 font-semibold">{categoryLabel(category)}</span>
              <span className={summary === "All allowed" ? "text-sm text-emerald-700 dark:text-emerald-400" : "text-sm text-muted-foreground"}>
                {summary}
              </span>
            </button>
            {isOpen && (
              <ul className="divide-y divide-slate-100 pb-2 pl-12 pr-5 sm:pr-6 dark:divide-slate-800">
                {entries.map((entry) => {
                  const label = permissionLabel(entry.key, entry.label);
                  const allowed = granted.has(entry.key);
                  return (
                    <li key={entry.key} className="flex items-center justify-between gap-3 py-3 text-sm">
                      <span id={`perm-${entry.key}`}>{label}</span>
                      {isEditing ? (
                        <Switch
                          aria-labelledby={`perm-${entry.key}`}
                          checked={allowed}
                          disabled={isLocked(entry.key)}
                          onCheckedChange={(checked) => onToggle(entry.key, checked)}
                        />
                      ) : allowed ? (
                        <span className="flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
                          <Check className="h-4 w-4" />
                          Allowed
                        </span>
                      ) : (
                        <span className="flex items-center gap-1.5 text-muted-foreground">
                          <Minus className="h-4 w-4" />
                          Not allowed
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

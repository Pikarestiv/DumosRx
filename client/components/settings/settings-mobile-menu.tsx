import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { canAccessSettingsTab } from "@/lib/constants/settings-tabs";
import { cn } from "@/lib/utils";
import { SETTINGS_NAV_GROUPS, type SettingsNavItem } from "./settings-nav-items";
import { SETTINGS_CARD_SURFACE } from "./shared/settings-card";

interface SettingsMobileMenuProps {
  isAdmin?: boolean;
  /** Per-tab permission resolver from use-settings. Omitted (tests, and any
   * caller that predates the Store & Settings keys) falls back to isAdmin. */
  canAccessTab?: (tab: string) => boolean;
  branchSwitcher?: ReactNode;
}

/** Read by __tests__/settings-tabs-have-nav-entries.test.ts: a tab with no
 * entry here is unreachable by tapping. */
export const SETTINGS_MOBILE_MENU_TAB_VALUES = SETTINGS_NAV_GROUPS.flatMap((group) =>
  group.items.map((item) => item.value),
);

function MenuRow({ item, danger }: { item: SettingsNavItem; danger: boolean }) {
  return (
    <Link
      href={`/settings/${item.value}`}
      className="flex items-center gap-4 px-4 py-3.5 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60"
    >
      <div
        className={cn(
          "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
          danger ? "bg-destructive/10 text-destructive" : "bg-primary/10 text-primary",
        )}
      >
        <item.icon className="h-5 w-5" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <span className={cn("text-[15px] font-semibold", danger && "text-destructive")}>{item.label}</span>
        <span className="text-xs text-muted-foreground">{item.description}</span>
      </div>
      <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground/50" />
    </Link>
  );
}

export function SettingsMobileMenu({ isAdmin = false, canAccessTab, branchSwitcher }: SettingsMobileMenuProps) {
  const isVisible = (item: SettingsNavItem) =>
    canAccessTab ? canAccessTab(item.value) : canAccessSettingsTab(item.value, isAdmin, () => isAdmin);

  return (
    <div className="mx-auto flex max-w-md flex-col gap-5 pb-10">
      {SETTINGS_NAV_GROUPS.map((group) => {
        const visibleItems = group.items.filter(isVisible);
        if (visibleItems.length === 0) return null;

        return (
          <div key={group.id} className="flex flex-col gap-2">
            {group.label && (
              <div className="px-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {group.label}
              </div>
            )}
            {group.id === "branch" && branchSwitcher}
            <div className={cn(SETTINGS_CARD_SURFACE, "divide-y divide-slate-100 overflow-hidden dark:divide-slate-800")}>
              {visibleItems.map((item) => (
                <MenuRow key={item.value} item={item} danger={group.id === "danger"} />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

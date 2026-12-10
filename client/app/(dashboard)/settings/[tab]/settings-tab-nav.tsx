import React, { type ReactNode } from "react";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SETTINGS_NAV_GROUPS, type SettingsNavItem } from "@/components/settings/settings-nav-items";
import { cn } from "@/lib/utils";
import { canAccessSettingsTab } from "@/lib/constants/settings-tabs";

interface SettingsTabNavProps {
  isAdmin: boolean;
  // Per-tab permission resolver from use-settings.
  // Rationale: docs/CLIENT_COMMENTS.md#block-app-(dashboard)-settings-[tab]-settings-tab-nav-tsx-L27
  canAccessTab?: (tab: string) => boolean;
  branchSwitcher?: ReactNode;
}

export { SETTINGS_NAV_TAB_VALUES } from "@/components/settings/settings-nav-items";

/** Tab nav only. Pairs with sibling <TabsContent> panels owned by the parent, which switches page content on selection. */
function SettingsTabNavInner({ isAdmin, canAccessTab, branchSwitcher }: SettingsTabNavProps) {
  const isVisible = (item: SettingsNavItem) =>
    canAccessTab ? canAccessTab(item.value) : canAccessSettingsTab(item.value, isAdmin, () => isAdmin);

  return (
    <TabsList className="hidden md:flex flex-col h-auto bg-transparent p-0 gap-0 justify-start md:w-full">
      {SETTINGS_NAV_GROUPS.map((group) => {
        const visibleItems = group.items.filter(isVisible);
        if (visibleItems.length === 0) return null;
        const isDanger = group.id === "danger";

        return (
          <div key={group.id} className="w-full border-t border-slate-100 py-2 first:border-t-0 first:pt-0 dark:border-slate-800">
            {group.label && (
              <div className="px-3 pt-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {group.label}
              </div>
            )}
            {group.id === "branch" && branchSwitcher && <div className="px-1 pb-2">{branchSwitcher}</div>}
            {visibleItems.map((item) => (
              <TabsTrigger
                key={item.value}
                value={item.value}
                className={cn(
                  "flex-none !justify-start w-full gap-3 px-3 py-2.5 h-auto rounded-xl border-0 text-sm font-medium data-[state=active]:bg-primary/10 data-[state=active]:text-primary data-[state=active]:shadow-none data-[state=active]:hover:bg-primary/10 data-[state=active]:hover:text-primary data-[state=inactive]:hover:bg-slate-100 dark:data-[state=inactive]:hover:bg-slate-800",
                  isDanger && "text-destructive data-[state=active]:bg-destructive/10 data-[state=active]:text-destructive data-[state=active]:hover:bg-destructive/10 data-[state=active]:hover:text-destructive",
                )}
              >
                <item.icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </TabsTrigger>
            ))}
          </div>
        );
      })}
    </TabsList>
  );
}

// Memoized: its props are a boolean and a stable useCallback, but it renders ~18 triggers and sits inside a component that…
// Rationale: docs/CLIENT_COMMENTS.md#block-app-(dashboard)-settings-[tab]-settings-tab-nav-tsx-L195
export const SettingsTabNav = React.memo(SettingsTabNavInner);

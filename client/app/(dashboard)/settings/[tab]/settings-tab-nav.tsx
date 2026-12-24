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
    <TabsList className="hidden md:flex md:w-full h-auto flex-col items-stretch justify-start gap-0 overflow-visible rounded-xl border border-slate-200 bg-white p-2.5 shadow-none md:shadow-none dark:border-slate-800 dark:bg-slate-900">
      {SETTINGS_NAV_GROUPS.map((group) => {
        const visibleItems = group.items.filter(isVisible);
        if (visibleItems.length === 0) return null;
        const isDanger = group.id === "danger";

        return (
          <div key={group.id} className={cn("flex w-full flex-col gap-px", isDanger ? "mt-px" : "mt-3 border-t border-slate-100 pt-1 first:mt-0 first:border-t-0 first:pt-0 dark:border-slate-800")}>
            {group.label && (
              <div className="px-3 pt-2.5 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                {group.label}
              </div>
            )}
            {group.id === "branch" && branchSwitcher && <div className="mx-0.5 mt-1 mb-2">{branchSwitcher}</div>}
            {visibleItems.map((item) => (
              <TabsTrigger
                key={item.value}
                value={item.value}
                className={cn(
                  "flex-none !justify-start w-full gap-3 px-3 py-2 h-auto rounded-lg border-0 bg-transparent text-sm font-normal text-slate-700 shadow-none dark:text-slate-300 data-[state=active]:bg-primary/10 data-[state=active]:font-semibold data-[state=active]:text-primary data-[state=active]:shadow-none data-[state=active]:hover:bg-primary/10 data-[state=active]:hover:text-primary data-[state=inactive]:hover:border-0 data-[state=inactive]:hover:bg-slate-100 data-[state=inactive]:hover:text-foreground dark:data-[state=inactive]:hover:bg-slate-800",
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

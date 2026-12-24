import type { ReactNode } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { STORE_LIST_TABS, type StoreListTab } from "@/lib/admin/store-list-filters";

const TAB_LABELS = new Map<StoreListTab, string>([
  ["all", "All"],
  ["need_you", "Need you"],
  ["trial", "On trial"],
  ["test", "Test stores"],
  ["archived", "Archived"],
]);

interface StoreListTabsProps {
  value: StoreListTab;
  counts: Record<string, number> | undefined;
  onChange: (tab: StoreListTab) => void;
  children: ReactNode;
}

export function StoreListTabs({ value, counts, onChange, children }: StoreListTabsProps) {
  return (
    <Tabs value={value} activationMode="manual" className="gap-6" onValueChange={(next) => onChange(STORE_LIST_TABS.find((tab) => tab === next) ?? "all")}>
      <TabsList className="h-auto w-full justify-start gap-6 overflow-x-auto rounded-none border-b border-slate-200 bg-transparent p-0 dark:border-slate-800">
        {STORE_LIST_TABS.map((tab) => {
          const label = TAB_LABELS.get(tab) ?? tab;
          const count = counts?.[tab];
          return (
            <TabsTrigger
              key={tab}
              value={tab}
              aria-label={count === undefined ? label : `${label}, ${count}`}
              className="h-11 flex-none rounded-none border-0 border-b-2 border-transparent px-0 text-base font-semibold text-slate-500 shadow-none data-[state=active]:border-indigo-600 data-[state=active]:bg-transparent data-[state=active]:text-slate-900 data-[state=active]:shadow-none dark:text-slate-400 dark:data-[state=active]:border-indigo-400 dark:data-[state=active]:bg-transparent dark:data-[state=active]:text-white"
            >
              {label}
              {count !== undefined && (
                <span
                  aria-hidden
                  className={cn(
                    "rounded-full px-2 py-0.5 text-xs font-semibold",
                    tab === "need_you" && count > 0
                      ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                      : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
                  )}
                >
                  {count.toLocaleString()}
                </span>
              )}
            </TabsTrigger>
          );
        })}
      </TabsList>
      {STORE_LIST_TABS.map((tab) => (
        <TabsContent key={tab} value={tab} forceMount hidden={tab !== value}>
          {tab === value && children}
        </TabsContent>
      ))}
    </Tabs>
  );
}

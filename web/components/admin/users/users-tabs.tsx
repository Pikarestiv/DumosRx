import type { ReactNode } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { UsersTab } from "@/hooks/use-users-url";

interface UsersTabsProps {
  value: UsersTab;
  counts: { owners?: number | null; team?: number | null };
  showTeam: boolean;
  onChange: (tab: UsersTab) => void;
  children: ReactNode;
}

const TRIGGER =
  "h-11 flex-none rounded-none border-0 border-b-2 border-transparent px-0 text-base font-semibold text-slate-500 shadow-none data-[state=active]:border-indigo-600 data-[state=active]:bg-transparent data-[state=active]:text-slate-900 data-[state=active]:shadow-none dark:text-slate-400 dark:data-[state=active]:border-indigo-400 dark:data-[state=active]:bg-transparent dark:data-[state=active]:text-white";

export function UsersTabs({ value, counts, showTeam, onChange, children }: UsersTabsProps) {
  const tabs: Array<{ tab: UsersTab; label: string; count?: number | null }> = [
    { tab: "owners", label: "Store owners", count: counts.owners },
    ...(showTeam ? [{ tab: "team" as const, label: "Your team", count: counts.team }] : []),
  ];
  return (
    <Tabs value={value} activationMode="manual" className="gap-6" onValueChange={(next) => onChange(next === "team" ? "team" : "owners")}>
      <TabsList className="h-auto w-full justify-start gap-8 overflow-x-auto rounded-none border-b border-slate-200 bg-transparent p-0 dark:border-slate-800">
        {tabs.map(({ tab, label, count }) => (
          <TabsTrigger key={tab} value={tab} aria-label={count == null ? label : `${label}, ${count}`} className={TRIGGER}>
            {label}
            {count != null && (
              <span aria-hidden className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {count.toLocaleString()}
              </span>
            )}
          </TabsTrigger>
        ))}
      </TabsList>
      {tabs.map(({ tab }) => (
        <TabsContent key={tab} value={tab} forceMount hidden={tab !== value}>
          {tab === value && children}
        </TabsContent>
      ))}
    </Tabs>
  );
}

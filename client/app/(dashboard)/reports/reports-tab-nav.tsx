"use client";

import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useHasPermission } from "@/lib/hooks/use-permissions";

const tabTriggerClass =
  "relative h-11 flex-none rounded-none border-0 bg-transparent px-1 pb-2.5 pt-2 text-[14px] font-medium text-muted-foreground shadow-none whitespace-nowrap after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:rounded-full after:bg-transparent hover:text-foreground data-[state=active]:bg-transparent data-[state=active]:text-primary data-[state=active]:shadow-none data-[state=active]:after:bg-primary dark:data-[state=active]:bg-transparent";

/** Tab nav only. Pairs with sibling <TabsContent> panels owned by the parent, which switches page content on selection. */
export function ReportsTabNav({ canViewAnalytics = false }: { canViewAnalytics?: boolean }) {
  const canViewReports = useHasPermission("view_reports");

  return (
    <TabsList className="h-auto w-full justify-start gap-6 overflow-x-auto rounded-none border-b border-slate-200 dark:border-slate-800 bg-transparent p-0 shadow-none">
      {canViewReports && (
        <TabsTrigger value="reports" className={tabTriggerClass}>
          All reports
        </TabsTrigger>
      )}
      <TabsTrigger value="daily_close" className={tabTriggerClass}>
        Daily close
      </TabsTrigger>
      {canViewAnalytics && (
        <TabsTrigger value="analytics" className={tabTriggerClass}>
          Analytics
        </TabsTrigger>
      )}
    </TabsList>
  );
}

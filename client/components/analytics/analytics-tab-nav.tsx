import { TabsList, TabsTrigger } from "@/components/ui/tabs";

interface AnalyticsTabNavProps {
  canViewFinancialReports: boolean;
}

/** Tab nav only; pairs with sibling <TabsContent> panels owned by the parent, which switches page content on selection. */
export function AnalyticsTabNav({ canViewFinancialReports }: AnalyticsTabNavProps) {
  return (
    <div className="w-full md:w-max inline-flex gap-1 bg-background border rounded-[11px] p-1 overflow-x-auto">
      <TabsList className="bg-transparent border-none !shadow-none p-0 flex space-x-1 h-auto">
        <TabsTrigger
          value="sales"
          className="px-4 py-2 rounded-lg text-[13px] font-semibold whitespace-nowrap shrink-0 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-none data-[state=inactive]:bg-transparent data-[state=inactive]:text-muted-foreground"
        >
          Sales
        </TabsTrigger>
        {canViewFinancialReports && (
          <TabsTrigger
            value="profit-loss"
            className="px-4 py-2 rounded-lg text-[13px] font-semibold whitespace-nowrap shrink-0 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-none data-[state=inactive]:bg-transparent data-[state=inactive]:text-muted-foreground"
          >
            Profit
          </TabsTrigger>
        )}
        <TabsTrigger
          value="stock_batches"
          className="px-4 py-2 rounded-lg text-[13px] font-semibold whitespace-nowrap shrink-0 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-none data-[state=inactive]:bg-transparent data-[state=inactive]:text-muted-foreground"
        >
          Stock
        </TabsTrigger>
        <TabsTrigger
          value="customers"
          className="px-4 py-2 rounded-lg text-[13px] font-semibold whitespace-nowrap shrink-0 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-none data-[state=inactive]:bg-transparent data-[state=inactive]:text-muted-foreground"
        >
          Customers
        </TabsTrigger>
        <TabsTrigger
          value="staff"
          className="px-4 py-2 rounded-lg text-[13px] font-semibold whitespace-nowrap shrink-0 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-none data-[state=inactive]:bg-transparent data-[state=inactive]:text-muted-foreground"
        >
          Staff
        </TabsTrigger>
      </TabsList>
    </div>
  );
}

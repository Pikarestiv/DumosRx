import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

interface PurchaseOrderStatusFilterProps {
  activeTab: string;
  onTabChange: (tab: string) => void;
}

/** Filter chips, not tabs. Narrows the list/table above; no content switch of its own. */
export function PurchaseOrderStatusFilter({
  activeTab,
  onTabChange,
}: PurchaseOrderStatusFilterProps) {
  return (
    <Tabs
      value={activeTab}
      onValueChange={onTabChange}
      className="w-full"
      variant="chips"
    >
      <TabsList className="w-full md:w-max justify-start overflow-x-auto touch-hide-scrollbar">
        <TabsTrigger
          value="all"
          className="border border-border/50 data-[state=inactive]:bg-card data-[state=inactive]:border-border data-[state=inactive]:hover:text-primary data-[state=inactive]:hover:border-primary/50 data-[state=inactive]:hover:bg-primary/10"
        >
          All Orders
        </TabsTrigger>
        <TabsTrigger
          value="pending"
          className="border border-border/50 data-[state=inactive]:bg-card data-[state=inactive]:border-border data-[state=inactive]:hover:text-primary data-[state=inactive]:hover:border-primary/50 data-[state=inactive]:hover:bg-primary/10"
        >
          Drafts
        </TabsTrigger>
        <TabsTrigger
          value="sent"
          className="border border-border/50 data-[state=inactive]:bg-card data-[state=inactive]:border-border data-[state=inactive]:hover:text-primary data-[state=inactive]:hover:border-primary/50 data-[state=inactive]:hover:bg-primary/10"
        >
          Ordered
        </TabsTrigger>
        <TabsTrigger
          value="partially_received"
          className="border border-border/50 data-[state=inactive]:bg-card data-[state=inactive]:border-border data-[state=inactive]:hover:text-primary data-[state=inactive]:hover:border-primary/50 data-[state=inactive]:hover:bg-primary/10"
        >
          Partial
        </TabsTrigger>
        <TabsTrigger
          value="received"
          className="border border-border/50 data-[state=inactive]:bg-card data-[state=inactive]:border-border data-[state=inactive]:hover:text-primary data-[state=inactive]:hover:border-primary/50 data-[state=inactive]:hover:bg-primary/10"
        >
          Received
        </TabsTrigger>
        <TabsTrigger
          value="overdue"
          className="data-[state=inactive]:bg-card data-[state=inactive]:border-border data-[state=inactive]:hover:bg-primary/10 data-[state=inactive]:hover:border-primary/50 data-[state=inactive]:hover:text-primary data-[state=active]:bg-red-500/20 data-[state=active]:text-red-600 data-[state=active]:hover:text-red-600 data-[state=active]:border-red-600"
        >
          Overdue
        </TabsTrigger>
        <TabsTrigger
          value="due-soon"
          className="data-[state=inactive]:bg-card data-[state=inactive]:border-border data-[state=inactive]:hover:bg-primary/10 data-[state=inactive]:hover:border-primary/50 data-[state=inactive]:hover:text-primary data-[state=active]:bg-amber-500/20 data-[state=active]:text-amber-600 data-[state=active]:hover:text-amber-600 data-[state=active]:border-amber-600"
        >
          Due Soon
        </TabsTrigger>
        <TabsTrigger
          value="missing-expiry"
          className="data-[state=inactive]:bg-card data-[state=inactive]:border-border data-[state=inactive]:hover:bg-primary/10 data-[state=inactive]:hover:border-primary/50 data-[state=inactive]:hover:text-primary data-[state=active]:bg-orange-500/20 data-[state=active]:text-orange-600 data-[state=active]:hover:text-orange-600 data-[state=active]:border-orange-600"
        >
          Missing Expiry
        </TabsTrigger>
      </TabsList>
    </Tabs>
  );
}

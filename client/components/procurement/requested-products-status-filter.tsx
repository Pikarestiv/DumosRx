import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { RequestedProductStatus } from "@/lib/db/requested-products-queries";

type RequestStatusFilter = RequestedProductStatus | "all";

interface RequestedProductsStatusFilterProps {
  statusFilter: RequestStatusFilter;
  setStatusFilter: (val: RequestStatusFilter) => void;
}

/** Filter chips, not tabs. Narrows the list/table above; no content switch of its own. */
export function RequestedProductsStatusFilter({
  statusFilter,
  setStatusFilter,
}: RequestedProductsStatusFilterProps) {
  return (
    <Tabs
      variant="chips"
      value={statusFilter}
      onValueChange={(v) => setStatusFilter(v as RequestStatusFilter)}
    >
      <TabsList className="w-full md:w-max justify-start overflow-x-auto touch-hide-scrollbar">
        <TabsTrigger
          value="all"
          className="border border-border/50 data-[state=inactive]:bg-card data-[state=inactive]:border-border data-[state=inactive]:hover:text-primary data-[state=inactive]:hover:border-primary/50 data-[state=inactive]:hover:bg-primary/10"
        >
          All
        </TabsTrigger>
        <TabsTrigger
          value="pending"
          className="border border-border/50 data-[state=inactive]:bg-card data-[state=inactive]:border-border data-[state=inactive]:hover:text-primary data-[state=inactive]:hover:border-primary/50 data-[state=inactive]:hover:bg-primary/10"
        >
          Pending
        </TabsTrigger>
        <TabsTrigger
          value="ordered"
          className="border border-border/50 data-[state=inactive]:bg-card data-[state=inactive]:border-border data-[state=inactive]:hover:text-primary data-[state=inactive]:hover:border-primary/50 data-[state=inactive]:hover:bg-primary/10"
        >
          Ordered
        </TabsTrigger>
        <TabsTrigger
          value="arrived"
          className="border border-border/50 data-[state=inactive]:bg-card data-[state=inactive]:border-border data-[state=inactive]:hover:text-primary data-[state=inactive]:hover:border-primary/50 data-[state=inactive]:hover:bg-primary/10"
        >
          Arrived
        </TabsTrigger>
      </TabsList>
    </Tabs>
  );
}

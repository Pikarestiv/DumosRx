"use client";

import { useState, useEffect } from "react";
import {
  useRequestedProducts,
  useMarkRequestedProductAsOrderedMutation,
  useDeleteRequestedProductMutation,
} from "@/lib/hooks/use-requested-products";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { SearchClearButton } from "@/components/ui/search-input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Card } from "@/components/ui/card";
import { Search, PackageSearch } from "lucide-react";
import { genericFuzzySearch } from "@/lib/utils/search";
import { useSearchParams, useRouter, usePathname } from "next/navigation";
import { RequestItemDialog } from "@/components/pos/request-item-dialog";
import { RequestedProductMobileCard } from "./requested-product-mobile-card";
import { RequestedProductRow } from "./requested-product-row";
import { RequestedProductsStatusFilter } from "./requested-products-status-filter";
import { usePullToRefreshHandler } from "@/lib/context/pull-to-refresh-context";
import { useAuth } from "@/lib/context/auth-context";
import { EmptyState } from "@/components/ui/empty-state";
import type { RequestedProductStatus } from "@/lib/db/requested-products-queries";

type RequestStatusFilter = RequestedProductStatus | "all";

function NoRequestedProductsCard({
  isAuditor,
  onRequestProduct,
}: {
  isAuditor: boolean;
  onRequestProduct: () => void;
}) {
  return (
    <EmptyState
      icon={PackageSearch}
      title="No requested products found"
      className="py-10"
      action={
        isAuditor
          ? undefined
          : { label: "Request a Product", onClick: onRequestProduct }
      }
    />
  );
}

function NoRequestedProductsRow({
  isAuditor,
  onRequestProduct,
}: {
  isAuditor: boolean;
  onRequestProduct: () => void;
}) {
  return (
    <TableRow>
      <TableCell colSpan={6} className="text-center">
        <EmptyState
          icon={PackageSearch}
          title="No requested products found"
          className="py-10"
          action={
            isAuditor
              ? undefined
              : { label: "Request a Product", onClick: onRequestProduct }
          }
        />
      </TableCell>
    </TableRow>
  );
}

export function RequestedProductsTab() {
  const {
    data: requests = [],
    isLoading: loading,
    refetch: fetchRequests,
  } = useRequestedProducts();
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<RequestStatusFilter>("all");
  const [showAddDialog, setShowAddDialog] = useState(false);
  const { user } = useAuth();
  const isAuditor = user?.role === "auditor";

  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const addActionRequested = searchParams.get("action") === "add";
  const [handledAddAction, setHandledAddAction] = useState(false);
  if (addActionRequested !== handledAddAction) {
    setHandledAddAction(addActionRequested);
    if (addActionRequested) setShowAddDialog(true);
  }

  useEffect(() => {
    if (addActionRequested) {
      const params = new URLSearchParams(searchParams.toString());
      params.delete("action");
      router.replace(`${pathname}?${params.toString()}`);
    }
  }, [addActionRequested, searchParams, router, pathname]);

  // Refresh requests if dialog is closed
  useEffect(() => {
    if (!showAddDialog) {
      void fetchRequests();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showAddDialog]);

  usePullToRefreshHandler(async () => {
    await fetchRequests();
  });

  const markAsOrderedMutation = useMarkRequestedProductAsOrderedMutation();
  const deleteMutation = useDeleteRequestedProductMutation();

  // Only one of these two actions should ever be in flight for a given row
  // at a time; whichever mutation is pending, its own variables (the
  // request id it was called with) doubles as the "which row is busy" flag.
  const busyId = markAsOrderedMutation.isPending
    ? markAsOrderedMutation.variables
    : deleteMutation.isPending
      ? deleteMutation.variables
      : null;

  const handleMarkAsOrdered = (id: string) => {
    if (busyId) return;
    markAsOrderedMutation.mutate(id);
  };

  const handleDelete = (id: string) => {
    if (busyId) return;
    deleteMutation.mutate(id);
  };

  const copyToClipboard = (text: string) => {
    void navigator.clipboard.writeText(text);
    toast.success("Copied to clipboard");
  };

  const preFilteredRequests = requests.filter((r) => {
    if (statusFilter === "all") return true;
    return r.status === statusFilter;
  });

  const { results: filteredRequests } = genericFuzzySearch(
    searchQuery,
    preFilteredRequests,
    ["product_name", "requested_by_customer"],
  );

  return (
    <div className="flex flex-col flex-1 min-h-0">
      <Card className="rounded-none md:rounded-[14px] gap-0 border-0 md:border md:border-border bg-transparent md:bg-card shadow-none md:shadow-[0_1px_2px_rgba(16,24,40,0.04)] flex flex-col flex-1 overflow-hidden">
        <div className="px-0 md:px-4 pb-4 md:pb-[18px] border-b-0 md:border-b border-border flex flex-col gap-4">
          <div className="relative w-full">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
            <Input
              type="text"
              placeholder="Search requested items..."
              className={`pl-9 ${searchQuery ? "pr-8" : ""} h-9 text-[13px] rounded-[10px] bg-card md:bg-muted border-border`}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchQuery && <SearchClearButton onClick={() => setSearchQuery("")} />}
          </div>
          <RequestItemDialog
            open={showAddDialog}
            onOpenChange={setShowAddDialog}
          />

          <RequestedProductsStatusFilter
            statusFilter={statusFilter}
            setStatusFilter={setStatusFilter}
          />
        </div>

        <div className="flex-1 overflow-auto">
          {/* Mobile: card list */}
          <div className="md:hidden flex flex-col gap-2 px-0 py-3">
            {loading && (
              <div className="h-24 flex items-center justify-center text-muted-foreground text-[13px]">
                Loading requests...
              </div>
            )}
            {!loading && filteredRequests.length === 0 && (
              <NoRequestedProductsCard
                isAuditor={isAuditor}
                onRequestProduct={() => setShowAddDialog(true)}
              />
            )}
            {!loading &&
              filteredRequests.length > 0 &&
              filteredRequests.map((req) => (
                <RequestedProductMobileCard
                  key={req.id}
                  req={req}
                  onMarkAsOrdered={handleMarkAsOrdered}
                  onDelete={handleDelete}
                  busy={busyId === req.id}
                />
              ))}
          </div>

          {/* Desktop: table */}
          <Table className="hidden md:table">
            <TableHeader>
              <TableRow className="hover:bg-transparent border-b border-border">
                <TableHead className="pl-4 text-[11px] font-bold text-muted-foreground uppercase tracking-wide h-11 align-middle">
                  Product Name
                </TableHead>
                <TableHead className="text-[11px] font-bold text-muted-foreground uppercase tracking-wide h-11 align-middle">
                  Requested By
                </TableHead>
                <TableHead className="text-[11px] font-bold text-muted-foreground uppercase tracking-wide h-11 align-middle">
                  Quantity / Requests
                </TableHead>
                <TableHead className="text-[11px] font-bold text-muted-foreground uppercase tracking-wide h-11 align-middle">
                  Status
                </TableHead>
                <TableHead className="text-[11px] font-bold text-muted-foreground uppercase tracking-wide h-11 align-middle">
                  Date
                </TableHead>
                <TableHead className="text-right pr-4 text-[11px] font-bold text-muted-foreground uppercase tracking-wide h-11 align-middle">
                  Actions
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && (
                <TableRow>
                  <TableCell colSpan={6} className="text-center h-24">
                    Loading requests...
                  </TableCell>
                </TableRow>
              )}
              {!loading && filteredRequests.length === 0 && (
                <NoRequestedProductsRow
                  isAuditor={isAuditor}
                  onRequestProduct={() => setShowAddDialog(true)}
                />
              )}
              {!loading &&
                filteredRequests.length > 0 &&
                filteredRequests.map((req) => (
                  <RequestedProductRow
                    key={req.id}
                    req={req}
                    onMarkAsOrdered={handleMarkAsOrdered}
                    onDelete={handleDelete}
                    onCopy={copyToClipboard}
                    busy={busyId === req.id}
                  />
                ))}
            </TableBody>
          </Table>
        </div>
      </Card>
    </div>
  );
}

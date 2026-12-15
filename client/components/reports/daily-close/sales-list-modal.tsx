import { useState, useMemo } from "react";
import { ResponsiveModal } from "@/components/ui/responsive-modal";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatReportMoney, shortReceiptNumber } from "@/lib/utils/report-cell-format";
import { saleUsesMethod } from "@/lib/utils/sale-payment-parts";
import { useDisplayName } from "@/lib/hooks/use-uppercase-display";
import { paymentMethodLabel } from "../payment-method-select";
import { formatDateSafe, parseLocalDateOnly } from "@/lib/utils/date-utils";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { SearchClearButton } from "@/components/ui/search-input";
import { Receipt } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { genericFuzzySearch } from "@/lib/utils/search";
import type { Sale } from "@/lib/types/sale";
import { PriceAdjustmentBadge } from "@/components/pos/price-adjustment-badge";

interface SalesListModalProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  reportDate: string;
  salesToday: (Sale & { item_names?: string })[];
  paymentFilter: string;
  setPaymentFilter: (filter: string) => void;
  setSelectedSale: (sale: Sale) => void;
  currencyCode?: string;
}

export function SalesListModal({
  isOpen,
  onOpenChange,
  reportDate,
  salesToday,
  paymentFilter,
  setPaymentFilter,
  setSelectedSale,
  currencyCode,
}: SalesListModalProps) {
  const displayName = useDisplayName();
  const [salesSearch, setSalesSearch] = useState("");

  const filteredSales = useMemo(() => {
    let searched = salesToday;

    if (salesSearch.trim()) {
      // Same fuzzy-search + "||" tokenization fix as pos-transaction-history.tsx.
      const searchable = salesToday.map((s) => ({
        id: s.id,
        transaction_number: s.transaction_number,
        item_names: s.item_names?.replace(/\|\|/g, " ") || "",
      }));
      const { results } = genericFuzzySearch(salesSearch, searchable, [
        "transaction_number",
        "item_names",
      ]);
      const matchedIds = new Set(results.map((r) => r.id));
      searched = salesToday.filter((s) => matchedIds.has(s.id));
    }

    return searched.filter((s) =>
      paymentFilter === "mixed" ? s.payment_method?.toLowerCase() === "mixed" : saleUsesMethod(s, paymentFilter),
    );
  }, [salesToday, salesSearch, paymentFilter]);

  return (
    <ResponsiveModal open={isOpen} onOpenChange={onOpenChange} title={<>Sales on {formatDateSafe(parseLocalDateOnly(reportDate), "dd/MM/yyyy", reportDate)}</>}  className="sm:max-w-4xl max-h-[80vh] flex flex-col pt-6">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-4">
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <Select value={paymentFilter} onValueChange={setPaymentFilter}>
              <SelectTrigger className="w-[140px] h-8">
                <SelectValue placeholder="Payment Method" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All methods</SelectItem>
                <SelectItem value="cash">Cash</SelectItem>
                <SelectItem value="card">POS / Card</SelectItem>
                <SelectItem value="transfer">Transfer</SelectItem>
                <SelectItem value="credit">On credit</SelectItem>
                <SelectItem value="mixed">Split</SelectItem>
              </SelectContent>
            </Select>
            <div className="relative w-full sm:w-[200px]">
              <Input
                placeholder="Search receipt or item..."
                value={salesSearch}
                onChange={(e) => setSalesSearch(e.target.value)}
                className={`h-8 w-full ${salesSearch ? "pr-8" : ""}`}
              />
              {salesSearch && <SearchClearButton onClick={() => setSalesSearch("")} />}
            </div>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Time</TableHead>
                <TableHead>Receipt No</TableHead>
                <TableHead>Payment</TableHead>
                <TableHead className="text-right">Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredSales.length === 0 && <EmptySalesRow />}
              {filteredSales.length > 0 && filteredSales.map((sale) => (
                <TableRow
                  key={sale.id}
                  className="cursor-pointer hover:bg-muted/50"
                  onClick={() => setSelectedSale(sale)}
                >
                  <TableCell>
                    {formatDateSafe(sale.transaction_date, "HH:mm", "")}
                  </TableCell>
                  <TableCell className="font-medium">
                    {shortReceiptNumber(sale.transaction_number)}
                    <span className="ml-2 inline-flex gap-1 align-middle">
                      <PriceAdjustmentBadge markup={sale.price_markup_total} cut={sale.price_cut_total} currencyCode={currencyCode} />
                    </span>
                    {sale.item_names && (
                      <span className="block text-[12px] font-normal text-muted-foreground">
                        {displayName(sale.item_names.replace(/\|\|/g, ", "))}
                      </span>
                    )}
                  </TableCell>
                  <TableCell>
                    {paymentMethodLabel(sale.payment_method?.toLowerCase()) ?? sale.payment_method}
                  </TableCell>
                  <TableCell className="text-right font-bold">
                    {formatReportMoney(sale.total_amount, currencyCode)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </ResponsiveModal>
  );
}

function EmptySalesRow() {
  return (
    <TableRow>
      <TableCell colSpan={4}>
        <EmptyState icon={Receipt} title="No sales found" className="py-8" />
      </TableCell>
    </TableRow>
  );
}

"use client";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatCurrency } from "@/lib/utils";
import { RotateCcw } from "lucide-react";
import type { SaleItemDetail, SaleServiceDetail } from "@/lib/types/sale";
import { useUppercaseDisplayClass } from "@/lib/hooks/use-uppercase-display";
import { useMediaQuery } from "@/hooks/use-media-query";
import { LinePriceNote } from "@/components/pos/price-adjustment-badge";
import { groupParentAndChildLines } from "@/lib/utils/sale-lines-hierarchy";

export function TransactionItemsView({
  items,
  services,
  currencyCode,
}: {
  items: SaleItemDetail[];
  services?: SaleServiceDetail[];
  currencyCode?: string;
}) {
  const capsClass = useUppercaseDisplayClass();
  const isDesktop = useMediaQuery("(min-width: 640px)");
  const orderedItems = groupParentAndChildLines(
    items ?? [],
    (item) => item.id,
    (item) => item.parent_line_id,
  );
  return (
    <>
      {/* Desktop Table View */}
      {isDesktop && (
      <div className="hidden sm:block mt-6 border border-border rounded-md overflow-hidden">
        <Table>
          <TableHeader className="bg-muted/50">
            <TableRow>
              <TableHead>Item</TableHead>
              <TableHead className="text-right">Qty</TableHead>
              <TableHead className="text-right">Price</TableHead>
              <TableHead className="text-right">Total</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {orderedItems.map((item: SaleItemDetail) => (
              <TableRow key={item.id} className={item.parent_line_id ? "bg-muted/20" : undefined}>
                <TableCell className={`font-medium ${capsClass} ${item.parent_line_id ? "pl-6 text-muted-foreground" : ""}`}>
                  {item.parent_line_id ? `+ ${item.product_name || "Unknown Item"}` : item.product_name || "Unknown Item"}
                </TableCell>
                <TableCell className="text-right">
                  <span>{item.quantity}</span>
                  {(item.originally_owed ?? 0) > 0 && (
                    <span className="text-amber-600 dark:text-amber-400 text-xs font-medium block">
                      {item.quantity > (item.originally_owed ?? 0)
                        ? `${item.quantity - (item.originally_owed ?? 0)} recorded · ${item.originally_owed} owed`
                        : `${item.originally_owed} owed`}
                    </span>
                  )}
                  {(item.returned_quantity ?? 0) > 0 && (
                    <span className="text-destructive text-xs ml-1 font-medium block">
                      (-{item.returned_quantity} returned)
                    </span>
                  )}
                </TableCell>
                <TableCell className="text-right text-muted-foreground">
                  {formatCurrency(item.unit_price, currencyCode)}
                  <LinePriceNote unitPrice={item.unit_price} listPrice={item.list_price} currencyCode={currencyCode} />
                </TableCell>
                <TableCell className="text-right font-semibold">
                  {formatCurrency(item.total_price, currencyCode)}
                </TableCell>
              </TableRow>
            ))}
            {services?.map((svc: SaleServiceDetail) => (
              <TableRow key={svc.id}>
                <TableCell className={`font-medium ${capsClass}`}>
                  <span className="flex items-center gap-2">
                    {svc.service_name || svc.name || "Service"}
                    <span className="text-[10px] font-semibold tracking-wider uppercase px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                      Service
                    </span>
                  </span>
                </TableCell>
                <TableCell className="text-right">
                  <span>{svc.quantity}</span>
                  {(svc.returned_quantity ?? 0) > 0 && (
                    <span className="text-destructive text-xs ml-1 font-medium block">
                      (-{svc.returned_quantity} returned)
                    </span>
                  )}
                </TableCell>
                <TableCell className="text-right text-muted-foreground">
                  {formatCurrency(svc.unit_price, currencyCode)}
                </TableCell>
                <TableCell className="text-right font-semibold">
                  {formatCurrency(svc.total_price ?? svc.unit_price * svc.quantity, currencyCode)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      )}

      {/* Mobile Cards View */}
      {!isDesktop && (
      <div className="sm:hidden mt-5 space-y-3">
        <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">
          Items
        </h4>
        {orderedItems.map((item: SaleItemDetail) => (
          <div
            key={item.id}
            className={`bg-card border border-border rounded-[14px] p-3.5 shadow-sm ${item.parent_line_id ? "ml-4 border-l-2 border-l-primary/40" : ""}`}
          >
            <div className={`font-semibold text-[14px] text-foreground mb-2 leading-tight ${capsClass}`}>
              {item.parent_line_id ? `+ ${item.product_name || "Unknown Item"}` : item.product_name || "Unknown Item"}
            </div>
            <div className="flex justify-between items-center text-[13px] mb-2.5">
              <span className="text-muted-foreground">
                Qty:{" "}
                <span className="font-semibold text-foreground ml-1">
                  {item.quantity}
                </span>
                {(item.originally_owed ?? 0) > 0 && (
                  <span className="text-amber-600 dark:text-amber-400 text-xs font-medium ml-1.5 block">
                    ({item.quantity > (item.originally_owed ?? 0)
                      ? `${item.quantity - (item.originally_owed ?? 0)} recorded · ${item.originally_owed} owed`
                      : `${item.originally_owed} owed`})
                  </span>
                )}
              </span>
              <span className="text-muted-foreground">
                Price:{" "}
                <span className="font-medium text-foreground ml-1">
                  {formatCurrency(item.unit_price, currencyCode)}
                </span>
              </span>
            </div>
            <LinePriceNote unitPrice={item.unit_price} listPrice={item.list_price} currencyCode={currencyCode} />
            <div className="flex justify-between items-center pt-2.5 border-t border-border/60">
              <span className="text-[12px] font-semibold text-muted-foreground uppercase tracking-wide">
                Total
              </span>
              <span className="font-bold text-[15px] text-primary">
                {formatCurrency(item.total_price, currencyCode)}
              </span>
            </div>
            {(item.returned_quantity ?? 0) > 0 && (
              <div className="mt-2 pt-2 border-t border-destructive/10 text-[12px] font-semibold text-destructive flex items-center">
                <RotateCcw className="w-3 h-3 mr-1" />
                {item.returned_quantity} units returned
              </div>
            )}
          </div>
        ))}
        {services?.map((svc: SaleServiceDetail) => (
          <div
            key={svc.id}
            className="bg-card border border-border rounded-[14px] p-3.5 shadow-sm"
          >
            <div className={`font-semibold text-[14px] text-foreground mb-2 leading-tight flex items-center justify-between ${capsClass}`}>
              <span>{svc.service_name || svc.name || "Service"}</span>
              <span className="text-[10px] font-semibold tracking-wider uppercase px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                Service
              </span>
            </div>
            <div className="flex justify-between items-center text-[13px] mb-2.5">
              <span className="text-muted-foreground">
                Qty:{" "}
                <span className="font-semibold text-foreground ml-1">
                  {svc.quantity}
                </span>
              </span>
              <span className="text-muted-foreground">
                Price:{" "}
                <span className="font-medium text-foreground ml-1">
                  {formatCurrency(svc.unit_price, currencyCode)}
                </span>
              </span>
            </div>
            <div className="flex justify-between items-center pt-2.5 border-t border-border/60">
              <span className="text-[12px] font-semibold text-muted-foreground uppercase tracking-wide">
                Total
              </span>
              <span className="font-bold text-[15px] text-primary">
                {formatCurrency(svc.total_price ?? svc.unit_price * svc.quantity, currencyCode)}
              </span>
            </div>
            {(svc.returned_quantity ?? 0) > 0 && (
              <div className="mt-2 pt-2 border-t border-destructive/10 text-[12px] font-semibold text-destructive flex items-center">
                <RotateCcw className="w-3 h-3 mr-1" />
                {svc.returned_quantity} units returned
              </div>
            )}
          </div>
        ))}
      </div>
      )}
    </>
  );
}

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { TableCell, TableRow } from "@/components/ui/table";
import { Check, Copy, Trash2, Loader2, Phone } from "lucide-react";
import type { RequestedProduct } from "@/lib/db/requested-products-queries";
import { parseRequestedByContacts, requestStatusLabel } from "@/lib/utils/requested-product-contacts";
import { formatDateToDDMMYYYY } from "@/lib/utils/date-utils";
import { ProductName } from "@/components/ui/product-name";

interface RequestedProductRowProps {
  req: RequestedProduct;
  onMarkAsOrdered: (id: string) => void;
  onDelete: (id: string) => void;
  onCopy: (text: string) => void;
  busy?: boolean;
}

export function RequestedProductRow({
  req,
  onMarkAsOrdered,
  onDelete,
  onCopy,
  busy = false,
}: RequestedProductRowProps) {
  const contacts = parseRequestedByContacts(req.requested_by_customer);

  return (
    <TableRow className="border-b border-border/50 hover:bg-accent/20 transition-colors group">
      <TableCell className="font-medium py-[14px] pl-4">
        <div className="flex items-center gap-2">
          <span className="text-[13.5px] font-semibold text-primary">
            <ProductName name={req.product_name} />
          </span>
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6 opacity-0 group-hover:opacity-100 text-muted-foreground hover:bg-primary hover:text-primary-foreground transition-all"
            onClick={() => onCopy(req.product_name)}
            aria-label={`Copy ${req.product_name} to clipboard`}
            title="Copy to clipboard"
          >
            <Copy className="h-2 w-2" aria-hidden="true" />
          </Button>
        </div>
        {req.notes && (
          <div
            className="text-[11px] text-muted-foreground mt-1 truncate max-w-[240px]"
            title={req.notes}
          >
            Note: {req.notes}
          </div>
        )}
      </TableCell>
      <TableCell className="text-muted-foreground text-[13.5px] py-[14px]">
        {contacts.length === 0 ? (
          "Anonymous"
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            {contacts.map((contact) =>
              contact.phone ? (
                <a
                  key={contact.label}
                  href={`tel:${contact.phone.replace(/\s+/g, "")}`}
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300 transition-colors"
                  aria-label={`Call ${contact.name} at ${contact.phone}`}
                >
                  <Phone className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>{contact.label}</span>
                </a>
              ) : (
                <span key={contact.label} className="text-[13px] text-foreground/80">
                  {contact.label}
                </span>
              ),
            )}
          </div>
        )}
      </TableCell>
      <TableCell className="py-[14px]">
        <div className="flex flex-col gap-1 items-start">
          <Badge
            variant={req.quantity > 5 ? "destructive" : "secondary"}
            className="text-xs"
          >
            Qty: {req.quantity || 1}
          </Badge>
          <span className="text-[11px] text-muted-foreground">
            {req.request_count}{" "}
            {req.request_count === 1 ? "request" : "requests"}
          </span>
        </div>
      </TableCell>
      <TableCell className="py-[14px]">
        <Badge
          variant={req.status === "pending" ? "outline" : "default"}
          className={
            req.status !== "pending"
              ? "bg-emerald-500/10 text-emerald-600 border-emerald-200 shadow-none"
              : "bg-amber-500/10 text-amber-600 border-amber-200 shadow-none"
          }
        >
          {requestStatusLabel(req.status)}
        </Badge>
      </TableCell>
      <TableCell className="text-sm text-muted-foreground py-[14px]">
        {formatDateToDDMMYYYY(req.created_at)}
      </TableCell>
      <TableCell className="text-right py-[14px]">
        <div className="flex items-center justify-end gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
          {req.status === "pending" && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => onMarkAsOrdered(req.id)}
              title="Mark as ordered"
              className="h-8 text-xs"
              disabled={busy}
            >
              <Check className="h-3.5 w-3.5 mr-1.5 text-emerald-500" aria-hidden="true" />
              Mark Ordered
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-destructive/70 hover:text-destructive hover:bg-destructive/10"
            onClick={() => onDelete(req.id)}
            aria-label={`Delete request for ${req.product_name}`}
            title="Delete request"
            disabled={busy}
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            )}
          </Button>
        </div>
      </TableCell>
    </TableRow>
  );
}

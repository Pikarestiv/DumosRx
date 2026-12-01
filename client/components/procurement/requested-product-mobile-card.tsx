import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Check, Trash2, Loader2, Phone } from "lucide-react";
import type { RequestedProduct } from "@/lib/db/requested-products-queries";
import { parseRequestedByContacts, requestStatusLabel } from "@/lib/utils/requested-product-contacts";
import { formatDateToDDMMYYYY } from "@/lib/utils/date-utils";
import { ProductName } from "@/components/ui/product-name";

interface RequestedProductMobileCardProps {
  req: RequestedProduct;
  onMarkAsOrdered: (id: string) => void;
  onDelete: (id: string) => void;
  busy?: boolean;
}

export function RequestedProductMobileCard({
  req,
  onMarkAsOrdered,
  onDelete,
  busy = false,
}: RequestedProductMobileCardProps) {
  const contacts = parseRequestedByContacts(req.requested_by_customer);

  return (
    <div className="flex items-start gap-3 p-3 rounded-xl border border-border bg-card">
      <div className="min-w-0 flex-1">
        <span className="text-[13.5px] font-semibold text-primary truncate block">
          <ProductName name={req.product_name} />
        </span>
        {req.notes && (
          <div
            className="text-[11px] text-muted-foreground mt-0.5 truncate"
            title={req.notes}
          >
            Note: {req.notes}
          </div>
        )}
        <div className="text-[11.5px] text-muted-foreground mt-1 flex flex-wrap items-center gap-1.5">
          {contacts.length === 0 ? (
            <span>Anonymous</span>
          ) : (
            contacts.map((contact) =>
              contact.phone ? (
                <a
                  key={contact.label}
                  href={`tel:${contact.phone.replace(/\s+/g, "")}`}
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-500/20 bg-emerald-500/10 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300"
                  aria-label={`Call ${contact.name} at ${contact.phone}`}
                >
                  <Phone className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                  <span>{contact.label}</span>
                </a>
              ) : (
                <span key={contact.label}>{contact.label}</span>
              ),
            )
          )}
          <span>&middot; Qty {req.quantity || 1}</span>
          <span>
            &middot; {req.request_count}{" "}
            {req.request_count === 1 ? "request" : "requests"}
          </span>
        </div>
        <div className="text-[11px] text-muted-foreground mt-0.5">
          {formatDateToDDMMYYYY(req.created_at)}
        </div>
      </div>
      <div className="flex flex-col items-end gap-2 shrink-0">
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
        <div className="flex items-center gap-1">
          {req.status === "pending" && (
            <Button
              variant="outline"
              size="icon"
              className="h-8 w-8 pointer-coarse:size-9"
              onClick={() => onMarkAsOrdered(req.id)}
              aria-label={`Mark ${req.product_name} as ordered`}
              title="Mark as ordered"
              disabled={busy}
            >
              <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 pointer-coarse:size-9 text-destructive/70 hover:text-destructive hover:bg-destructive/10"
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
      </div>
    </div>
  );
}

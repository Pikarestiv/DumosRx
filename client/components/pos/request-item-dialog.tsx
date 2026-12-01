"use client";

import { useMemo, useState } from "react";
import { ResponsiveModal } from "@/components/ui/responsive-modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Info, PackageSearch } from "lucide-react";
import { logRequestedProduct } from "@/lib/db/requested-products-queries";
import { formatRequestedByContact } from "@/lib/utils/requested-product-contacts";
import { toast } from "sonner";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getAllCustomers } from "@/lib/db/queries/customers";
import { getProductList } from "@/lib/db/queries/products";
import { SearchableInput } from "@/components/ui/searchable-input";
import { genericFuzzySearch } from "@/lib/utils/search";
import { useDebouncedValue } from "@/lib/hooks/use-debounced-value";
import { queryKeys } from "@/lib/query-keys";
import type { Customer } from "@/lib/types/customer";
import type { Product } from "@/lib/types/product";
import { useUppercaseDisplay, capitalizeWords } from "@/lib/hooks/use-uppercase-display";

export function RequestItemDialog({
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  initialProductName = "",
}: {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  initialProductName?: string;
}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const queryClient = useQueryClient();

  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;
  const setOpen =
    isControlled && controlledOnOpenChange
      ? controlledOnOpenChange
      : setInternalOpen;

  const [productName, setProductName] = useState(initialProductName);
  const uppercaseNames = useUppercaseDisplay();
  const capsClass = uppercaseNames ? "uppercase" : "capitalize";

  const [syncedFor, setSyncedFor] = useState({ open, initialProductName });
  if (syncedFor.open !== open || syncedFor.initialProductName !== initialProductName) {
    setSyncedFor({ open, initialProductName });
    if (open) setProductName(initialProductName);
  }
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);

  const { data: customers = [] } = useQuery({
    ...queryKeys.customers.posList(),
    queryFn: getAllCustomers,
    staleTime: 1000 * 60 * 5,
    enabled: open,
  });

  const { data: products = [] } = useQuery({
    ...queryKeys.products.list(),
    queryFn: getProductList,
    staleTime: 1000 * 60 * 5,
    enabled: open,
  });

  const debouncedProductName = useDebouncedValue(productName, 250);
  const possibleExistingMatch = useMemo(() => {
    const term = debouncedProductName.trim();
    if (term.length < 3) return null;
    const { results } = genericFuzzySearch(term, products, ["name"]);
    return results[0] || null;
  }, [debouncedProductName, products]);

  const handleCustomerChange = (nextName: string) => {
    setCustomerName(nextName);
    const trimmed = nextName.replace(/\s+/g, " ").trim().toLowerCase();
    if (!trimmed) return;
    const matched = customers.find((c: Customer) => {
      const full = `${c.first_name ?? ""} ${c.last_name ?? ""}`
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();
      return full === trimmed;
    });
    if (matched?.phone) {
      setCustomerPhone(matched.phone);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!productName.trim()) {
      toast.error("Product name is required");
      return;
    }

    setLoading(true);
    try {
      const contactString = formatRequestedByContact(
        customerName,
        customerPhone,
      );
      await logRequestedProduct(
        productName.trim(),
        contactString,
        parseInt(quantity) || 1,
        notes.trim() || undefined,
      );
      void queryClient.invalidateQueries(queryKeys.requestedProducts.all());
      toast.success("Request logged successfully");
      setOpen(false);
      setProductName("");
      setCustomerName("");
      setCustomerPhone("");
      setQuantity("1");
      setNotes("");
    } catch (error) {
      console.error("Failed to log request:", error);
      toast.error("An error occurred");
    } finally {
      setLoading(false);
    }
  };

  return (
    <ResponsiveModal
      open={open}
      onOpenChange={setOpen}
      title="Log Missing Product"
      className="sm:max-w-[460px]"
      footer={
        <div className="flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setOpen(false)}
            disabled={loading}
            className="mt-2 sm:mt-0"
          >
            Cancel
          </Button>
          <Button type="submit" form="request-item-form" disabled={loading}>
            {loading ? "Saving..." : "Save Request"}
          </Button>
        </div>
      }
    >
      <form id="request-item-form" onSubmit={(e) => void handleSubmit(e)}>
        <div className="grid gap-4 py-4">
          <div className="space-y-2">
            <Label htmlFor="name">
              Product Name <span className="text-destructive">*</span>
            </Label>
            <SearchableInput
              id="name"
              disablePortal
              placeholder="e.g., Panadol Extra"
              value={productName}
              onValueChange={setProductName}
              options={products.map((p: Product) => ({
                label: uppercaseNames
                  ? p.name.toUpperCase()
                  : capitalizeWords(p.name),
                value: p.name,
              }))}
              autoFocus
              required
            />
            {possibleExistingMatch && (
              <div className="text-[11.5px] text-amber-700 dark:text-amber-400 bg-amber-500/10 border border-amber-500/20 rounded-[10px] px-3 py-2.5 flex gap-2 items-start">
                <PackageSearch
                  className="w-[15px] h-[15px] shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <span>
                  We may already carry{" "}
                  <span className={`font-semibold ${capsClass}`}>
                    {possibleExistingMatch.name}
                  </span>
                  . Check the catalog before logging a new request; continue
                  anyway if this is genuinely a different or out-of-stock item.
                </span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="quantity">Quantity Asked For</Label>
              <Input
                id="quantity"
                type="number"
                inputMode="decimal"
                min="1"
                placeholder="1"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
              />
            </div>
            <div className="space-y-2 flex flex-col">
              <Label htmlFor="customer">Customer (Optional)</Label>
              <SearchableInput
                id="customer"
                disablePortal
                placeholder="Select or type..."
                value={customerName}
                onValueChange={handleCustomerChange}
                options={customers.map((c: Customer) => {
                  const fullName = `${c.first_name ?? ""} ${c.last_name ?? ""}`
                    .replace(/\s+/g, " ")
                    .trim();
                  return {
                    label: `${fullName}${c.phone ? ` (${c.phone})` : ""}`.trim(),
                    value: fullName,
                  };
                })}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="customerPhone">Customer Phone (Optional)</Label>
            <Input
              id="customerPhone"
              type="tel"
              inputMode="tel"
              placeholder="e.g., 0803 123 4567"
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="notes">Note / Deposit (Optional)</Label>
            <Textarea
              id="notes"
              placeholder="Deposit paid, brand preference, urgency, etc."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="resize-none h-16"
            />
          </div>

          <div className="text-[11.5px] text-primary/80 bg-primary/10 border border-primary/20 rounded-[10px] px-3 py-2.5 flex gap-2 items-start mt-1">
            <Info
              className="w-[15px] h-[15px] shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <span>
              Logged for restocking. Attach a customer name or phone to get an
              arrival alert when this item is received on a purchase order.
            </span>
          </div>
        </div>
      </form>
    </ResponsiveModal>
  );
}

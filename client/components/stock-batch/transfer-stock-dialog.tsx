"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ResponsiveModal } from "@/components/ui/responsive-modal";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useStore } from "@/lib/context/store-context";
import { useAuth } from "@/lib/context/auth-context";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { useStockVisibility } from "@/lib/hooks/use-stock-visibility";
import { TransferProductPicker } from "./transfer-product-picker";
import {
  getTransferableProducts,
  transferStock,
  type TransferableProductRow,
} from "@/lib/db/queries/stock-transfers";
import { TransferDevicePicker } from "./transfer-device-picker";

export interface TransferStockInitialPrefill {
  sourceStoreId: string;
  destStoreId?: string;
  sourceProductId: string;
  suggestedQty?: number;
  reason?: string;
}

interface TransferStockDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onTransferred: () => void;
  initialPrefill?: TransferStockInitialPrefill | null;
}

export function TransferStockDialog({
  open,
  onOpenChange,
  onTransferred,
  initialPrefill = null,
}: TransferStockDialogProps) {
  const { availableStores, activeStoreId } = useStore();
  const { user } = useAuth();
  const isAdmin = useHasPermission("manage_products");
  const { canSeeQuantities } = useStockVisibility();

  const [sourceStoreId, setSourceStoreId] = useState(
    () => initialPrefill?.sourceStoreId ?? "",
  );
  const [manualDestStoreId, setManualDestStoreId] = useState(
    () => initialPrefill?.destStoreId ?? "",
  );
  const destStoreId = isAdmin
    ? manualDestStoreId || initialPrefill?.destStoreId || ""
    : activeStoreId || "";
  const setDestStoreId = setManualDestStoreId;
  const [products, setProducts] = useState<TransferableProductRow[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(
    () => Boolean(initialPrefill?.sourceStoreId),
  );
  const [productId, setProductId] = useState(
    () => initialPrefill?.sourceProductId ?? "",
  );
  const [quantity, setQuantity] = useState(() =>
    initialPrefill?.suggestedQty && initialPrefill.suggestedQty > 0
      ? String(initialPrefill.suggestedQty)
      : "",
  );
  const [reason, setReason] = useState(() => initialPrefill?.reason ?? "");
  const [submitting, setSubmitting] = useState(false);

  const [appliedPrefill, setAppliedPrefill] = useState(initialPrefill);
  if (open && initialPrefill && appliedPrefill !== initialPrefill) {
    setAppliedPrefill(initialPrefill);
    setSourceStoreId(initialPrefill.sourceStoreId);
    setManualDestStoreId(initialPrefill.destStoreId ?? activeStoreId ?? "");
    setProductId(initialPrefill.sourceProductId);
    setQuantity(
      initialPrefill.suggestedQty && initialPrefill.suggestedQty > 0
        ? String(initialPrefill.suggestedQty)
        : "",
    );
    setReason(initialPrefill.reason ?? "");
    setLoadingProducts(true);
  }

  const reset = () => {
    setSourceStoreId("");
    setDestStoreId("");
    setProducts([]);
    setProductId("");
    setQuantity("");
    setReason("");
    setSubmitting(false);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next) reset();
    onOpenChange(next);
  };

  // Reload the transferable-product list (with live available quantities) whenever the source store changes, and drop any pr…
  // Rationale: docs/CLIENT_COMMENTS.md#line-components-stock-batch-transfer-stock-dialog-tsx-L73
  const changeSourceStore = (nextStoreId: string) => {
    if (nextStoreId === sourceStoreId) return;
    setSourceStoreId(nextStoreId);
    setProductId("");
    if (nextStoreId) setLoadingProducts(true);
    else setProducts([]);
  };

  useEffect(() => {
    if (!sourceStoreId) return;
    let cancelled = false;
    getTransferableProducts(sourceStoreId)
      .then((rows) => {
        if (!cancelled) setProducts(rows);
      })
      .catch((err) => {
        console.error("Failed to load transferable products:", err);
        if (!cancelled) toast.error("Failed to load products for that store");
      })
      .finally(() => {
        if (!cancelled) setLoadingProducts(false);
      });
    return () => {
      cancelled = true;
    };
  }, [sourceStoreId]);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === productId) ?? null,
    [products, productId],
  );

  const [unitIds, setUnitIds] = useState<string[]>([]);
  const quantityNum = Number(quantity);
  const quantityValid = Number.isFinite(quantityNum) && quantityNum > 0;
  const exceedsAvailable =
    selectedProduct != null &&
    quantityValid &&
    quantityNum > selectedProduct.available_quantity;

  const canSubmit =
    !!sourceStoreId &&
    !!destStoreId &&
    sourceStoreId !== destStoreId &&
    !!productId &&
    quantityValid &&
    !exceedsAvailable &&
    !submitting;

  const handleConfirm = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    try {
      const result = await transferStock({
        sourceStoreId,
        destStoreId,
        productId,
        quantity: quantityNum,
        performedBy: user?.id ?? null,
        reason: reason.trim() || undefined,
        initiatedByRole: user?.role,
        unitIds: unitIds.length ? unitIds : undefined,
      });
      toast.success(
        `Transferred ${result.quantityTransferred} unit(s) of ${selectedProduct?.name ?? "product"}`,
      );
      onTransferred();
      handleOpenChange(false);
    } catch (err) {
      console.error("Stock transfer failed:", err);
      const message = err instanceof Error ? err.message : "Transfer failed";
      toast.error(
        !canSeeQuantities && message.startsWith("Insufficient stock")
          ? "Not enough stock in that store for that quantity"
          : message,
      );
    } finally {
      setSubmitting(false);
    }
  };

  const destStoreOptions = availableStores.filter(
    (s) => s.id !== sourceStoreId,
  );
  const sourceStoreOptions = availableStores.filter(
    (s) => s.id !== destStoreId,
  );

  return (
    <ResponsiveModal
      open={open}
      onOpenChange={handleOpenChange}
      title="Transfer stock"
      description="Move stock from one store to another. This creates a paired transfer entry in both stores' movement history."
      footer={
        <div className="flex justify-end gap-2 p-4">
          <Button
            variant="outline"
            className="hover:bg-primary/50"
            onClick={() => handleOpenChange(false)}
          >
            Cancel
          </Button>
          <Button onClick={() => void handleConfirm()} disabled={!canSubmit}>
            {submitting ? "Transferring..." : "Transfer Stock"}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4 pt-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="transfer-source-store">From store</Label>
            <Select value={sourceStoreId} onValueChange={changeSourceStore}>
              <SelectTrigger id="transfer-source-store" className="w-full">
                <SelectValue placeholder="Select source store" />
              </SelectTrigger>
              <SelectContent>
                {sourceStoreOptions.map((store) => (
                  <SelectItem key={store.id} value={store.id}>
                    {store.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="transfer-dest-store">To store</Label>
            {isAdmin ? (
              <Select value={destStoreId} onValueChange={setDestStoreId}>
                <SelectTrigger id="transfer-dest-store" className="w-full">
                  <SelectValue placeholder="Select destination store" />
                </SelectTrigger>
                <SelectContent>
                  {destStoreOptions.map((store) => (
                    <SelectItem key={store.id} value={store.id}>
                      {store.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <div
                id="transfer-dest-store"
                className="flex h-9 w-full items-center rounded-md border border-input bg-muted/50 px-3 text-sm text-muted-foreground"
              >
                {availableStores.find((s) => s.id === destStoreId)?.name ||
                  "Your store"}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label>Product</Label>
          <TransferProductPicker
            // Remounts (clearing its internal search text) whenever the
            // source store — and so the product list — changes, rather
            // than leaving stale search text from the previous store.
            key={sourceStoreId}
            products={products}
            loading={loadingProducts}
            disabled={!sourceStoreId || loadingProducts}
            productId={productId}
            onSelect={setProductId}
            showQuantities={canSeeQuantities}
            placeholder={
              !sourceStoreId
                ? "Select a source store first"
                : loadingProducts
                  ? "Loading products..."
                  : "Select a product"
            }
            emptyText={
              sourceStoreId && !loadingProducts
                ? "No transferable stock in that store"
                : "No option found."
            }
          />
        </div>

        <TransferDevicePicker productId={productId} sourceStoreId={sourceStoreId} value={unitIds} onChange={(ids) => { setUnitIds(ids); setQuantity(ids.length ? String(ids.length) : ""); }} />
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="transfer-quantity">Quantity</Label>
          <Input
            id="transfer-quantity"
            type="number"
            min={1}
            step={1}
            inputMode="numeric"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            placeholder="0"
            disabled={!productId}
          />
          {selectedProduct && canSeeQuantities && (
            <p className="text-xs text-muted-foreground">
              {selectedProduct.available_quantity}{" "}
              {selectedProduct.base_unit || "unit"}(s) available
            </p>
          )}
          {selectedProduct && !canSeeQuantities && (
            <p className={`text-xs ${exceedsAvailable ? "text-destructive" : "text-muted-foreground"}`}>
              {exceedsAvailable ? "Not enough for that quantity" : "Available"}
            </p>
          )}
          {exceedsAvailable && canSeeQuantities && (
            <p className="text-xs text-destructive">
              Only {selectedProduct?.available_quantity} available - reduce the
              quantity.
            </p>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="transfer-reason">Reason (optional)</Label>
          <Input
            id="transfer-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Rebalancing low stock"
          />
        </div>
      </div>
    </ResponsiveModal>
  );
}

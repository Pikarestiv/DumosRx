import { useState } from "react";
import { Barcode, ChevronDown, MoreHorizontal, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { useImportExportActions } from "@/components/stock-batch/import-export-actions";
import { useBulkShowOnlineActions } from "./bulk-show-online-actions";
import { useAuth } from "@/lib/context/auth-context";
import { useStore } from "@/lib/context/store-context";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { BarcodeBulkPrintDialog } from "@/components/stock-batch/barcode-bulk-print-dialog";
import type { Product } from "./types";

interface ProductActionsMenuProps {
  onManageCategories: () => void;
  onProductsChanged: () => void;
  filteredProductIds?: string[];
  labelProducts?: Product[];
}

export function ProductActionsMenu({ onManageCategories, onProductsChanged, filteredProductIds, labelProducts }: ProductActionsMenuProps) {
  const isWide = useMediaQuery("(min-width: 640px)");
  const hydrated = useHydrated();
  const isDesktop = isWide || !hydrated;
  const { canManageStockBatch } = useAuth();
  const { storeProfile } = useStore();
  const canPrintLabels = useHasPermission("print_product_labels");
  const [showLabels, setShowLabels] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const importExport = useImportExportActions({ onImported: onProductsChanged, filteredProductIds });
  const bulkOnline = useBulkShowOnlineActions({ onUpdated: onProductsChanged });
  const hasOnlineStore = storeProfile?.online_store_enabled === 1;

  if (!canManageStockBatch && !(canPrintLabels && labelProducts)) return null;

  const closeSheet = () => setSheetOpen(false);

  return (
    <>
      {isDesktop ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="outline" size="sm" className="shrink-0 gap-1.5 text-[12px] sm:h-9" aria-label="Product actions">
              <span className="hidden sm:inline">Product actions</span>
              <MoreHorizontal className="h-4 w-4 sm:hidden" />
              <ChevronDown className="hidden h-3.5 w-3.5 sm:inline" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {canPrintLabels && labelProducts && (
              <DropdownMenuItem onSelect={() => setShowLabels(true)}>
                <Barcode className="h-3.5 w-3.5" />
                Print barcode labels
              </DropdownMenuItem>
            )}
            {canManageStockBatch && (
              <>
                {importExport.menuItems}
                {hasOnlineStore && bulkOnline.menuItems}
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={onManageCategories}>
                  <Settings2 className="h-3.5 w-3.5" />
                  Manage categories
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="shrink-0 gap-1.5 text-[12px] sm:h-9"
            aria-label="Product actions"
            onClick={() => setSheetOpen(true)}
          >
            <MoreHorizontal className="h-4 w-4" />
          </Button>
          <Drawer open={sheetOpen} onOpenChange={setSheetOpen}>
            <DrawerContent className="bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 px-4 pb-4">
              <DrawerHeader className="px-0 pb-3 border-b border-slate-200 dark:border-slate-800 text-left">
                <DrawerTitle className="text-base font-bold">Product actions</DrawerTitle>
              </DrawerHeader>
              <div className="py-2 space-y-1 max-h-[70dvh] overflow-y-auto">
                {canPrintLabels && labelProducts && (
                  <button
                    type="button"
                    onClick={() => {
                      closeSheet();
                      setShowLabels(true);
                    }}
                    className="w-full flex items-center gap-3 rounded-xl px-3 py-3 text-left text-sm font-medium text-foreground hover:bg-muted/60 transition-colors"
                  >
                    <Barcode className="h-4 w-4 text-muted-foreground shrink-0" />
                    <span>Print barcode labels</span>
                  </button>
                )}
                {canManageStockBatch && (
                  <>
                    {importExport.renderSheetItems(closeSheet)}
                    {hasOnlineStore && bulkOnline.renderSheetItems(closeSheet)}
                    <div className="pt-1 mt-1 border-t border-slate-200 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => {
                          closeSheet();
                          onManageCategories();
                        }}
                        className="w-full flex items-center gap-3 rounded-xl px-3 py-3 text-left text-sm font-medium text-foreground hover:bg-muted/60 transition-colors"
                      >
                        <Settings2 className="h-4 w-4 text-muted-foreground shrink-0" />
                        <span>Manage categories</span>
                      </button>
                    </div>
                  </>
                )}
              </div>
            </DrawerContent>
          </Drawer>
        </>
      )}
      {canManageStockBatch && (
        <>
          {importExport.overlays}
          {hasOnlineStore && bulkOnline.overlays}
        </>
      )}
      {showLabels && labelProducts && (
        <BarcodeBulkPrintDialog
          isOpen
          onClose={() => setShowLabels(false)}
          products={labelProducts.map((p) => ({
            id: p.id,
            name: p.name,
            barcode: p.barcode,
            unit_price: p.sellingPrice,
          }))}
        />
      )}
    </>
  );
}

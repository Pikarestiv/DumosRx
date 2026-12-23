import { toast } from "sonner";
import { useDisplayName } from "@/lib/hooks/use-uppercase-display";
import { findScanMatches } from "@/lib/pos/scan-pipeline";
import type { POSProduct } from "@/lib/types/product";

interface Params {
  products: POSProduct[];
  searchTerm: string;
  setSearchTerm: (term: string) => void;
  addToCart: (product: POSProduct) => boolean | void;
  onMultipleMatches?: (matches: POSProduct[], scannedBarcode: string) => void;
  /** Tried when no barcode matches, e.g. a device's IMEI or serial; resolves true when it handled the code. */
  onUnknownCode?: (code: string) => Promise<boolean>;
}

/** Barcode-scan handling for the POS search box: Enter-to-scan and the shared scan-success lookup. */
export function usePOSScan({
  products,
  searchTerm,
  setSearchTerm,
  addToCart,
  onMultipleMatches,
  onUnknownCode,
}: Params) {
  const displayName = useDisplayName();

  const handleScanSuccess = (scannedBarcode: string) => {
    if (!scannedBarcode.trim()) return;
    const matches = findScanMatches(scannedBarcode, products);

    if (matches.length === 1) {
      if (matches[0].is_addon) {
        toast.error("Add-on items cannot be sold on their own. Select a main menu item first.");
        setSearchTerm("");
        return;
      }
      const added = addToCart(matches[0]) !== false;
      setSearchTerm("");
      if (added) {
        toast.success(`Scanned: ${displayName(matches[0].name)}`);
      }
    } else if (matches.length > 1) {
      if (onMultipleMatches) {
        onMultipleMatches(matches, scannedBarcode);
        setSearchTerm("");
      } else {
        addToCart(matches[0]);
        setSearchTerm("");
        toast.info(
          `Multiple items have this barcode. Added ${displayName(matches[0].name)}.`,
        );
      }
    } else if (onUnknownCode) {
      void onUnknownCode(scannedBarcode.trim()).then((handled) => {
        setSearchTerm("");
        if (!handled) toast.error(`No product found for barcode: ${scannedBarcode}`);
      });
    } else {
      toast.error(`No product found for barcode: ${scannedBarcode}`);
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && searchTerm.trim()) {
      handleScanSuccess(searchTerm.trim());
    }
  };

  return { handleKeyPress, handleScanSuccess };
}

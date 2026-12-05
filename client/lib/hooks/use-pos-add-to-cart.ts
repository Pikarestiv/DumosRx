import { useCallback, useState } from "react";
import { toast } from "sonner";
import type { ResolvedProductAddon } from "@/lib/db/queries/product-addons";
import type {
  AddToCartOptions,
  CartItem,
  Product,
  SelectedAddonInput,
  SpotSourcingConfig,
} from "@/lib/hooks/use-pos-cart";

interface Params {
  cart: CartItem[];
  addToCart: (product: Product, options?: AddToCartOptions) => void;
  isPrescriptionLocked: boolean;
  canSellWithoutStock: boolean;
  setSearchTerm: (update: (term: string) => string) => void;
  addonLinksByParent?: Record<string, ResolvedProductAddon[]>;
}

export function usePOSAddToCart({
  cart,
  addToCart,
  isPrescriptionLocked,
  canSellWithoutStock,
  setSearchTerm,
  addonLinksByParent = {},
}: Params) {
  const [spotSourceProduct, setSpotSourceProduct] = useState<Product | null>(null);
  const [addonPickerTarget, setAddonPickerTarget] = useState<{
    product: Product;
    addons: ResolvedProductAddon[];
  } | null>(null);

  const handleSpotSourceConfirm = useCallback(
    (config: SpotSourcingConfig, quantity?: number, sellingPrice?: number) => {
      if (!spotSourceProduct) return;
      addToCart(spotSourceProduct, {
        isSpotSourced: true,
        sourcingCost: config.sourcingCost,
        paymentSource: config.paymentSource,
        partner: config.partner,
        quantity: quantity ?? config.quantity,
        sellingPrice: sellingPrice ?? config.sellingPrice,
      });
      setSpotSourceProduct(null);
      setSearchTerm((term) => (term.trim().length > 0 ? "" : term));
    },
    [spotSourceProduct, addToCart, setSearchTerm],
  );

  const handleAddonPickerConfirm = useCallback(
    (selectedAddons: SelectedAddonInput[], parentQuantity: number) => {
      if (!addonPickerTarget) return;
      addToCart(addonPickerTarget.product, {
        quantity: parentQuantity,
        addons: selectedAddons,
      });
      setAddonPickerTarget(null);
      setSearchTerm((term) => (term.trim().length > 0 ? "" : term));
    },
    [addonPickerTarget, addToCart, setSearchTerm],
  );

  const handleAddToCart = useCallback(
    (product: Product) => {
      if (isPrescriptionLocked) {
        toast.info(
          "Cart is locked to this prescription. Edit the prescription to change medications.",
        );
        return;
      }
      if (product.is_addon) {
        addToCart(product);
        setSearchTerm((term) => (term.trim().length > 0 ? "" : term));
        return;
      }
      const needsShelfStock = product.track_stock !== false && product.is_available !== false;
      if (needsShelfStock && product.stock <= 0 && !canSellWithoutStock) {
        const existingInCart = cart.find((item) => (item.product_id || item.id) === product.id);
        if (existingInCart?.is_spot_sourced) {
          addToCart(product);
          setSearchTerm((term) => (term.trim().length > 0 ? "" : term));
          return;
        }
        setSpotSourceProduct(product);
        return;
      }
      const linkedAddons = addonLinksByParent[product.id] ?? [];
      if (linkedAddons.length > 0 && product.is_available !== false) {
        setAddonPickerTarget({ product, addons: linkedAddons });
        setSearchTerm((term) => (term.trim().length > 0 ? "" : term));
        return;
      }
      addToCart(product);
      setSearchTerm((term) => (term.trim().length > 0 ? "" : term));
    },
    [isPrescriptionLocked, canSellWithoutStock, cart, addToCart, setSearchTerm, addonLinksByParent],
  );

  return {
    handleAddToCart,
    spotSourceProduct,
    setSpotSourceProduct,
    handleSpotSourceConfirm,
    addonPickerTarget,
    setAddonPickerTarget,
    handleAddonPickerConfirm,
  };
}

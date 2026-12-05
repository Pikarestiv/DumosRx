import { useCallback, useState } from "react";
import { toast } from "sonner";
import type { AddToCartOptions, CartItem, Product, SpotSourcingConfig } from "@/lib/hooks/use-pos-cart";

interface Params {
  cart: CartItem[];
  addToCart: (product: Product, options?: AddToCartOptions) => void;
  isPrescriptionLocked: boolean;
  canSellWithoutStock: boolean;
  setSearchTerm: (update: (term: string) => string) => void;
}

export function usePOSAddToCart({ cart, addToCart, isPrescriptionLocked, canSellWithoutStock, setSearchTerm }: Params) {
  const [spotSourceProduct, setSpotSourceProduct] = useState<Product | null>(null);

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

  const handleAddToCart = useCallback(
    (product: Product) => {
      if (isPrescriptionLocked) {
        toast.info(
          "Cart is locked to this prescription. Edit the prescription to change medications.",
        );
        return;
      }
      const needsShelfStock = product.track_stock !== false && product.is_available !== false;
      if (needsShelfStock && product.stock <= 0 && !canSellWithoutStock) {
        const existingInCart = cart.find((item) => item.id === product.id);
        if (existingInCart?.is_spot_sourced) {
          addToCart(product);
          setSearchTerm((term) => (term.trim().length > 0 ? "" : term));
          return;
        }
        setSpotSourceProduct(product);
        return;
      }
      addToCart(product);
      setSearchTerm((term) => (term.trim().length > 0 ? "" : term));
    },
    [isPrescriptionLocked, canSellWithoutStock, cart, addToCart, setSearchTerm],
  );

  return { handleAddToCart, spotSourceProduct, setSpotSourceProduct, handleSpotSourceConfirm };
}

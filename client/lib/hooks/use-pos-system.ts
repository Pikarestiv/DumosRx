import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams, useRouter, usePathname } from "next/navigation";
import { toast } from "sonner";
import { useQuery } from "@tanstack/react-query";
import { useStore } from "@/lib/context/store-context";
import { usePOSCart, type SpotSourcingConfig, type Product } from "@/lib/hooks/use-pos-cart";
import { usePOSPayment } from "@/lib/hooks/use-pos-payment";
import { useSmartSuggestions } from "@/hooks/use-smart-suggestions";
import { usePOSProductFilter } from "@/lib/hooks/use-pos-product-filter";
import { usePOSScan } from "@/lib/hooks/use-pos-scan";
import { getHeldTransactionCount } from "@/lib/db/queries/sales";
import { useFeatureGate } from "@/lib/hooks/use-feature-gate";
import { parseEnabledPaymentMethods } from "@/lib/payment-methods";
import { usePOSData, Customer } from "@/lib/hooks/use-pos-data";
import { usePOSPrescription } from "@/lib/hooks/use-pos-prescription";
import { usePOSReturnDeepLink } from "@/lib/hooks/use-pos-return-deep-link";
import { usePOSHeldTransactions } from "@/lib/hooks/use-pos-held-transactions";
import { usePOSKeyboardShortcuts } from "@/lib/hooks/use-pos-keyboard-shortcuts";
import { usePullToRefresh } from "@/lib/hooks/use-pull-to-refresh";
import { queryKeys } from "@/lib/query-keys";
import type { SaleWithDetails } from "@/lib/types/sale";

// Orchestrates every POS business-logic hook (cart, payment, prescriptions, held sales, scanning, keyboard shortcuts, pull-to-refresh) plus th…
// Rationale: docs/CLIENT_LIB_COMMENTS.md#hooks-use-pos-system-ts-L23
export function usePOSSystem() {
  const { t, storeProfile, vatPercentage, storeType } = useStore();
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Focuses the header search on arrival at POS — it's easy to miss at a glance since it sits in the header rather than the product grid, and th…
  // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-hooks-use-pos-system-ts-L29
  useEffect(() => {
    searchInputRef.current?.focus();
  }, []);
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const activeTab = searchParams.get("tab") || "products";

  const handleTabChange = (value: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", value);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  const [searchTerm, setSearchTerm] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [isMobileScannerOpen, setIsMobileScannerOpen] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(
    null,
  );
  const [showReturnDialog, setShowReturnDialog] = useState(false);
  const [saleToReturn, setSaleToReturn] = useState<SaleWithDetails | null>(
    null,
  );
  usePOSReturnDeepLink({
    searchParams,
    router,
    pathname,
    setSaleToReturn,
    setShowReturnDialog,
  });
  const [showHeldDialog, setShowHeldDialog] = useState(false);
  const [showClearCartDialog, setShowClearCartDialog] = useState(false);
  const { data: heldSalesCountData } = useQuery({
    ...queryKeys.heldTransactions.count(),
    queryFn: () => getHeldTransactionCount(),
  });
  const heldSalesCount = heldSalesCountData || 0;
  const {
    products,
    services,
    loadingServices,
    refetchServices,
    loadingProducts,
    productsLoadFailed,
    refetchProducts,
    recentSales,
    refetchSales,
    recentlySoldIds,
    commonlySoldIds,
    customers,
    loadingCustomers,
    paymentAccounts,
  } = usePOSData({ historyActive: activeTab === "history" });

  // POS doesn't use the shared DashboardLayout scroll container (its routes opt out of that entirely), so each tab wires pull-to-refresh directl…
  // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-hooks-use-pos-system-ts-L89
  const productsPullToRefresh = usePullToRefresh<HTMLDivElement>({
    onRefresh: async () => {
      await refetchProducts();
    },
  });
  const historyPullToRefresh = usePullToRefresh<HTMLDivElement>({
    onRefresh: async () => {
      await refetchSales();
    },
  });
  const {
    cart,
    addToCart,
    addServiceToCart,
    updateQuantity,
    removeFromCart,
    clearCart,
    restoreCart,
    subtotal,
    tax,
    total,
    discount,
    discountType,
    calculatedDiscount,
    setDiscount,
    setDiscountType,
    redeemedOption,
    redeemReward,
    clearRedemption,
    isResellerSale,
    setIsResellerSale,
    markupType,
    setMarkupType,
    updateUnitPrice,
    updateSpotSourcing,
  } = usePOSCart(products);
  const { canUseSmartSuggestions, canUseLoyaltyProgram, withRestriction, canSellWithoutStock } = useFeatureGate();
  const { suggestions } = useSmartSuggestions(cart, products);
  const requirePaymentAccount = storeProfile?.require_payment_account === 1;
  const requireSaleNotes = storeProfile?.require_sale_notes === 1;
  const enabledPaymentMethods = useMemo(
    () => parseEnabledPaymentMethods(storeProfile?.enabled_payment_methods),
    [storeProfile?.enabled_payment_methods],
  );
  const { dispensedRxId, setDispensedRxId, isRefillDispense } = usePOSPrescription({
    searchParams,
    products,
    cartLength: cart.length,
    restoreCart,
    router,
    pathname,
  });
  const {
    paymentMethod, setPaymentMethod, amountPaid, setAmountPaid,
    selectedAccountId, setSelectedAccountId, paymentSplits, setPaymentSplits,
    saleNote, setSaleNote,
    processingPayment, handlePayment, completedTransaction,
    showPaymentDialog, setShowPaymentDialog, showReceiptDialog, setShowReceiptDialog,
  } = usePOSPayment({
    cart,
    subtotal,
    tax,
    total,
    discount: calculatedDiscount,
    rawDiscount: discount,
    discountType,
    redeemedOption,
    selectedCustomer,
    setSelectedCustomer,
    clearCart,
    refetchProducts: () => void refetchProducts(),
    refetchSales: () => void refetchSales(),
    requirePaymentAccount,
    requireSaleNotes,
    dispensedRxId,
    setDispensedRxId,
    isRefillDispense,
    canUseLoyaltyProgram,
    isResellerSale,
    markupType,
    resellerCommissionPercentage: storeProfile?.reseller_commission_percentage ?? 0,
    loyaltyPointsPerCurrency: storeProfile?.loyalty_points_per_currency ?? 0.01,
    onInsufficientLoyaltyPoints: clearRedemption,
    recordShortfallAsOwed: canSellWithoutStock,
    storeType,
  });
  usePOSKeyboardShortcuts({
    searchInputRef,
    cartLength: cart.length,
    selectedCustomer,
    showPaymentDialog,
    setShowPaymentDialog,
    showReceiptDialog,
    setShowReceiptDialog,
    searchTerm,
    setSearchTerm,
    setShowClearCartDialog,
    setPaymentMethod,
  });
  const { handleHoldTransaction, handleRecallTransaction } =
    usePOSHeldTransactions({
      cart,
      total,
      discount,
      discountType,
      selectedCustomer,
      clearCart,
      setSelectedCustomer,
      products,
      services,
      restoreCart,
      customers,
      setShowHeldDialog,
      isResellerSale,
      markupType,
    });
  const { categories, filteredProducts, isFuzzyFallback } = usePOSProductFilter(
    products,
    searchTerm,
    categoryFilter,
  );

  const isPrescriptionLocked = !!dispensedRxId;
  const handleEditPrescription = isPrescriptionLocked
    ? () => router.push(`/prescriptions?action=add&edit_rx=${dispensedRxId}`)
    : undefined;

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
    (product: Parameters<typeof addToCart>[0]) => {
      if (isPrescriptionLocked) {
        toast.info(
          "Cart is locked to this prescription. Edit the prescription to change medications.",
        );
        return;
      }
      if (product.stock <= 0 && !canSellWithoutStock) {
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

  const [disambiguationProducts, setDisambiguationProducts] = useState<Product[] | null>(null);
  const [disambiguationBarcode, setDisambiguationBarcode] = useState<string | null>(null);

  const { handleKeyPress, handleScanSuccess } = usePOSScan({
    products,
    searchTerm,
    setSearchTerm,
    addToCart: handleAddToCart,
    onMultipleMatches: (matches, barcode) => {
      setDisambiguationProducts(matches);
      setDisambiguationBarcode(barcode);
    },
  });

  return {
    t,
    storeProfile,
    vatPercentage,
    searchInputRef,
    activeTab,
    handleTabChange,
    searchTerm,
    setSearchTerm,
    categoryFilter,
    setCategoryFilter,
    isMobileScannerOpen,
    setIsMobileScannerOpen,
    selectedCustomer,
    setSelectedCustomer,
    showReturnDialog,
    setShowReturnDialog,
    saleToReturn,
    setSaleToReturn,
    showHeldDialog,
    setShowHeldDialog,
    showClearCartDialog,
    setShowClearCartDialog,
    heldSalesCount,
    products,
    services,
    loadingServices,
    refetchServices,
    loadingProducts,
    productsLoadFailed,
    refetchProducts,
    recentSales,
    refetchSales,
    recentlySoldIds,
    commonlySoldIds,
    customers,
    loadingCustomers,
    paymentAccounts,
    productsPullToRefresh,
    historyPullToRefresh,
    cart,
    updateQuantity,
    removeFromCart,
    clearCart,
    subtotal,
    tax,
    total,
    discount,
    discountType,
    calculatedDiscount,
    setDiscount,
    setDiscountType,
    redeemedOption,
    redeemReward,
    clearRedemption,
    isResellerSale,
    setIsResellerSale,
    markupType,
    setMarkupType,
    updateUnitPrice,
    updateSpotSourcing,
    canUseSmartSuggestions,
    withRestriction,
    suggestions,
    requirePaymentAccount,
    requireSaleNotes,
    enabledPaymentMethods,
    paymentMethod, setPaymentMethod, amountPaid, setAmountPaid,
    selectedAccountId, setSelectedAccountId, paymentSplits, setPaymentSplits,
    saleNote, setSaleNote,
    processingPayment, handlePayment, completedTransaction,
    showPaymentDialog, setShowPaymentDialog, showReceiptDialog, setShowReceiptDialog,
    handleHoldTransaction, handleRecallTransaction,
    categories, filteredProducts, isFuzzyFallback,
    handleKeyPress, handleScanSuccess,
    isPrescriptionLocked,
    handleEditPrescription,
    handleAddToCart,
    addServiceToCart,
    spotSourceProduct,
    setSpotSourceProduct,
    handleSpotSourceConfirm,
    disambiguationProducts,
    setDisambiguationProducts,
    disambiguationBarcode,
    setDisambiguationBarcode,
  };
}

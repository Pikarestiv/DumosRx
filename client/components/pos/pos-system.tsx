"use client";
import { useCallback, useState } from "react";
import { PosDevicePanels, guardPendingDevices } from "./pos-device-panels";
import { useSearchParams } from "next/navigation";
import type { SaleWithDetails } from "@/lib/types/sale";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { usePOSSystem } from "@/lib/hooks/use-pos-system";
import { POSLayoutHeader } from "./pos-layout-header";
import { POSProductList } from "./pos-product-list";
import { POSServiceList } from "./pos-service-list";
import { POSCategoryFilter } from "./pos-category-filter";
import { POSMainTabNav } from "./pos-main-tab-nav";
import { POSTransactionHistory } from "./pos-transaction-history";
import { POSMobileSearch } from "./pos-mobile-search";
import { POSDialogs } from "./pos-dialogs";
import { PosCalculatorHost } from "./calculator/pos-calculator-host";
import { POSCartPanels } from "./pos-cart-panels";
import { SpotSourceDialog } from "./spot-source-dialog";
import { BarcodeDisambiguationDialog } from "./barcode-disambiguation-dialog";
import { POSScanModeHost } from "./scan-mode/pos-scan-mode-host";
import { primeScanAudio } from "@/lib/pos/scan-feedback";
import { PullToRefreshIndicator } from "@/components/ui/pull-to-refresh-indicator";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { useBarcodeWedge } from "@/lib/hooks/use-barcode-wedge";
import { useHidScannerStore } from "@/lib/hooks/use-hid-scanner-seen";
import { useUnsavedWork } from "@/lib/hooks/use-unsaved-work";
import { useCartLineLimitNote } from "@/lib/hooks/use-cart-line-limit-note";

export function POSSystem() {
  const pos = usePOSSystem();
  const {
    t, storeProfile, vatPercentage, searchInputRef, activeTab, handleTabChange,
    searchTerm, setSearchTerm, categoryFilter, setCategoryFilter,
    isMobileScannerOpen, setIsMobileScannerOpen, selectedCustomer, setSelectedCustomer,
    showReturnDialog, setShowReturnDialog, saleToReturn, setSaleToReturn,
    showHeldDialog, setShowHeldDialog, showClearCartDialog, setShowClearCartDialog,
    heldSalesCount, products, services, loadingServices, loadingProducts, productsLoadFailed,
    refetchProducts, recentSales, refetchSales, recentlySoldIds, commonlySoldIds,
    customers, loadingCustomers, paymentAccounts,
    productsPullToRefresh: {
      scrollRef: productsScrollRef,
      pullDistance: productsPullDistance,
      isRefreshing: productsIsRefreshing,
      threshold: productsPullThreshold,
    },
    historyPullToRefresh: {
      scrollRef: historyScrollRef,
      pullDistance: historyPullDistance,
      isRefreshing: historyIsRefreshing,
      threshold: historyPullThreshold,
    },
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
    requirePaymentAccount, requireSaleNotes, enabledPaymentMethods,
    paymentMethod, setPaymentMethod, amountPaid, setAmountPaid,
    selectedAccountId,
    setSelectedAccountId,
    paymentSplits,
    setPaymentSplits,
    saleNote,
    setSaleNote,
    processingPayment,
    handlePayment,
    completedTransaction,
    showPaymentDialog,
    setShowPaymentDialog,
    showReceiptDialog,
    setShowReceiptDialog,
    handleHoldTransaction,
    handleRecallTransaction,
    categories,
    filteredProducts,
    isFuzzyFallback,
    handleKeyPress,
    handleScanSuccess,
    isPrescriptionLocked,
    handleEditPrescription,
    handleAddToCart,
    addToCart,
    addServiceToCart,
    spotSourceProduct,
    setSpotSourceProduct,
    handleSpotSourceConfirm,
    addonPickerTarget,
    setAddonPickerTarget,
    handleAddonPickerConfirm,
    canSellWithoutStock,
    disambiguationProducts,
    setDisambiguationProducts,
    disambiguationBarcode,
  } = pos;

  useUnsavedWork(cart.length > 0 || showPaymentDialog);
  const lineLimitNote = useCartLineLimitNote(cart, products, canSellWithoutStock);
  useBarcodeWedge({
    onScan: (code) => {
      useHidScannerStore.getState().markSeen();
      handleScanSuccess(code);
    },
    searchInputRef,
    disabled: showPaymentDialog || showReceiptDialog || isMobileScannerOpen || Boolean(spotSourceProduct) || Boolean(addonPickerTarget),
  });

  // The Recent Sales tab is reachable by URL (?tab=history), so the panel and the resolved tab are gated here as well as the…
  // Rationale: docs/CLIENT_COMMENTS.md#line-components-pos-pos-system-tsx-L109
  const canViewSalesHistory = useHasPermission("view_sales_history");
  const resolvedTab = canViewSalesHistory ? activeTab : "products";

  // Stable: this is a prop of every virtualized transaction row, and a fresh
  // arrow here would re-render all of them on any POS state change.
  const handleReturnClick = useCallback(
    (sale: SaleWithDetails) => {
      setSaleToReturn(sale);
      setShowReturnDialog(true);
    },
    [setSaleToReturn, setShowReturnDialog],
  );

  const openScanMode = (open = true) => {
    if (open) primeScanAudio();
    setIsMobileScannerOpen(open);
  };
  const searchParams = useSearchParams();
  const [handledScanParams, setHandledScanParams] = useState<typeof searchParams | null>(null);
  const linkedAction = searchParams?.get("action");
  if ((linkedAction === "scan" || linkedAction === "held") && handledScanParams !== searchParams) {
    setHandledScanParams(searchParams);
    if (linkedAction === "scan") setIsMobileScannerOpen(true);
    else setShowHeldDialog(true);
  }

  const posDialogProps = {
    showPaymentDialog, setShowPaymentDialog, total, paymentMethod, setPaymentMethod,
    amountPaid, setAmountPaid, selectedAccountId, setSelectedAccountId,
    paymentSplits, setPaymentSplits, saleNote, setSaleNote, processingPayment, handlePayment,
    selectedCustomer, currencyCode: storeProfile?.currency, requirePaymentAccount,
    requireSaleNotes, enabledPaymentMethods, paymentAccounts: paymentAccounts || [],
    showReceiptDialog, setShowReceiptDialog, completedTransaction, showReturnDialog,
    setShowReturnDialog, saleToReturn, refetchProducts, refetchSales, showHeldDialog,
    setShowHeldDialog, handleRecallTransaction, showClearCartDialog, setShowClearCartDialog,
    clearCart, cartLength: cart.length, addonPickerTarget, setAddonPickerTarget,
    handleAddonPickerConfirm, catalogProducts: products, canSellWithoutStock,
  };

  return (
    <div
      className="flex flex-col lg:flex-row w-full overflow-hidden bg-background"
      style={{ height: "calc(var(--vv-height, 100dvh) - var(--tauri-top, env(safe-area-inset-top, 0px)))" }}
    >
      <div className={isMobileScannerOpen ? "contents lg:hidden" : "contents"}>
      <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
        <POSLayoutHeader
          searchTerm={searchTerm}
          onSearchChange={setSearchTerm}
          onKeyDown={handleKeyPress}
          searchInputRef={searchInputRef}
          heldSalesCount={heldSalesCount}
          onOpenHeldSales={() => setShowHeldDialog(true)}
          onOpenScanMode={() => openScanMode()}
          searchPlaceholder={
            resolvedTab === "services"
              ? "Search services (e.g. massage, styling)..."
              : undefined
          }
        />
        <PosDevicePanels cart={cart} addToCart={addToCart} removeFromCart={removeFromCart} />

        <div className="p-4 sm:p-6 sm:pt-3 sm:py-4 flex-1 overflow-hidden flex flex-col">
          <Tabs
            value={resolvedTab}
            onValueChange={handleTabChange}
            className="w-full flex-1 flex flex-col overflow-hidden"
          >
            <div className="flex-none flex mb-2 sm:mb-4">
              <POSMainTabNav />
            </div>
            <div className="flex-1 overflow-hidden relative">
              <TabsContent
                ref={productsScrollRef}
                value="products"
                className="absolute inset-0 overflow-y-auto mt-0 pr-1 flex flex-col gap-4"
              >
                <PullToRefreshIndicator
                  pullDistance={productsPullDistance}
                  isRefreshing={productsIsRefreshing}
                  threshold={productsPullThreshold}
                />
                <POSCategoryFilter
                  categories={categories}
                  value={categoryFilter}
                  onChange={setCategoryFilter}
                />

                {/* Mobile specific Customer Selector & Search */}
                <POSMobileSearch
                  selectedCustomer={selectedCustomer}
                  customers={customers}
                  loadingCustomers={loadingCustomers}
                  onSelectCustomer={setSelectedCustomer}
                  cartLength={cart.length}
                  searchTerm={searchTerm}
                  setSearchTerm={setSearchTerm}
                  handleKeyPress={handleKeyPress}
                  setIsMobileScannerOpen={openScanMode}
                />

                <POSProductList
                  loadingProducts={loadingProducts}
                  productsLoadFailed={productsLoadFailed}
                  onRetryLoadProducts={() => void refetchProducts()}
                  filteredProducts={filteredProducts}
                  isFuzzyFallback={isFuzzyFallback}
                  addToCart={handleAddToCart}
                  scrollElementRef={productsScrollRef}
                  productTerm={t("product")}
                  searchTerm={searchTerm}
                  currencyCode={storeProfile?.currency}
                  displayStockLevels={storeProfile?.display_stock_levels !== 0}
                  suggestions={suggestions}
                  recentlySoldIds={recentlySoldIds}
                  commonlySoldIds={commonlySoldIds}
                  cart={cart}
                  canUseSmartSuggestions={canUseSmartSuggestions}
                  onUpgradeClick={withRestriction(() => {}, {
                    featureAllowed: canUseSmartSuggestions,
                    featureKey: "smart_suggestions",
                  })}
                />
              </TabsContent>
              <TabsContent
                value="services"
                className="absolute inset-0 overflow-y-auto mt-0 pr-1 flex flex-col gap-4"
              >
                <POSServiceList
                  services={services}
                  loadingServices={loadingServices}
                  addToCart={addServiceToCart}
                  currencyCode={storeProfile?.currency}
                  cart={cart}
                  searchTerm={searchTerm}
                  onSearchChange={setSearchTerm}
                  onClearSearch={() => setSearchTerm("")}
                />
              </TabsContent>
              {canViewSalesHistory && (
                <TabsContent
                  ref={historyScrollRef}
                  value="history"
                  className="absolute inset-0 overflow-y-auto mt-0 pr-1"
                >
                  <PullToRefreshIndicator
                    pullDistance={historyPullDistance}
                    isRefreshing={historyIsRefreshing}
                    threshold={historyPullThreshold}
                  />
                  <POSTransactionHistory
                    recentSales={recentSales}
                    onReturnClick={handleReturnClick}
                    currencyCode={storeProfile?.currency}
                    scrollElementRef={historyScrollRef}
                  />
                </TabsContent>
              )}
            </div>
          </Tabs>
        </div>
      </div>
      </div>

      <POSCartPanels
        cart={cart}
        subtotal={subtotal}
        tax={tax}
        total={total}
        discount={discount}
        calculatedDiscount={calculatedDiscount}
        discountType={discountType}
        setDiscount={setDiscount}
        setDiscountType={setDiscountType}
        redeemedOption={redeemedOption}
        onRedeemReward={redeemReward}
        onClearRedemption={clearRedemption}
        vatPercentage={vatPercentage}
        currencyCode={storeProfile?.currency}
        updateQuantity={updateQuantity}
        removeFromCart={removeFromCart}
        onRequestClearCart={() => setShowClearCartDialog(true)}
        onCheckout={withRestriction(() => guardPendingDevices(() => setShowPaymentDialog(true)))}
        onHoldSale={() => void handleHoldTransaction()}
        heldSalesCount={heldSalesCount}
        onOpenHeldSales={() => setShowHeldDialog(true)}
        isPrescriptionLocked={isPrescriptionLocked}
        onEditPrescription={handleEditPrescription}
        isResellerSale={isResellerSale}
        setIsResellerSale={setIsResellerSale}
        markupType={markupType}
        setMarkupType={setMarkupType}
        updateUnitPrice={updateUnitPrice}
        updateSpotSourcing={updateSpotSourcing}
        selectedCustomer={selectedCustomer}
        customers={customers}
        loadingCustomers={loadingCustomers}
        onSelectCustomer={setSelectedCustomer}
        lineLimitNote={isMobileScannerOpen ? lineLimitNote : undefined}
      />
      {isMobileScannerOpen && <POSScanModeHost pos={pos} />}
      <POSDialogs {...posDialogProps} />
      <PosCalculatorHost cartTotal={total} currencyCode={storeProfile?.currency} />
      <SpotSourceDialog
        open={spotSourceProduct !== null}
        onOpenChange={(open) => !open && setSpotSourceProduct(null)}
        product={spotSourceProduct}
        currencyCode={storeProfile?.currency}
        onConfirm={handleSpotSourceConfirm}
      />
      <BarcodeDisambiguationDialog
        open={disambiguationProducts !== null}
        onOpenChange={(open) => !open && setDisambiguationProducts(null)}
        barcode={disambiguationBarcode}
        products={disambiguationProducts ?? []}
        onSelectProduct={(product) => handleAddToCart(product)}
        currencyCode={storeProfile?.currency}
      />
    </div>
  );
}

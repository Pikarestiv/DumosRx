"use client";

import { POSCustomerSelector } from "./pos-customer-selector";
import { POSCart } from "./pos-cart";
import { POSMobileCartWrapper } from "./pos-mobile-cart-wrapper";
import type { CartItem, RedeemedOption, MarkupType, SpotSourcingConfig, SpotSourcingSplitOptions } from "@/lib/hooks/use-pos-cart";
import type { Customer } from "@/lib/types/customer";

interface POSCartPanelsProps {
  cart: CartItem[];
  subtotal: number;
  tax: number;
  total: number;
  discount: number;
  calculatedDiscount?: number;
  discountType?: "fixed" | "percentage";
  setDiscount?: (discount: number) => void;
  setDiscountType?: (type: "fixed" | "percentage") => void;
  redeemedOption?: RedeemedOption | null;
  onRedeemReward?: (option: { id: string; label: string; points_cost: number; discount_value: number }) => void;
  onClearRedemption?: () => void;
  vatPercentage: number;
  currencyCode?: string;
  updateQuantity: (id: string, quantity: number) => void;
  removeFromCart: (id: string) => void;
  onRequestClearCart: () => void;
  onCheckout: () => void;
  onHoldSale?: () => void;
  heldSalesCount?: number;
  onOpenHeldSales?: () => void;
  isPrescriptionLocked?: boolean;
  onEditPrescription?: () => void;
  isResellerSale?: boolean;
  setIsResellerSale?: (value: boolean) => void;
  markupType?: MarkupType | null;
  setMarkupType?: (value: MarkupType | null) => void;
  updateUnitPrice?: (id: string, price: number) => void;
  updateSpotSourcing?: (
    id: string,
    config: SpotSourcingConfig | null,
    splitOptions?: SpotSourcingSplitOptions,
  ) => void;
  selectedCustomer: Customer | null;
  customers: Customer[];
  loadingCustomers: boolean;
  onSelectCustomer: (customer: Customer | null) => void;
  lineLimitNote?: (item: CartItem) => string | null;
}

/** Desktop right-rail cart + mobile bottom cart drawer, sharing the same cart/checkout props. */
export function POSCartPanels(props: POSCartPanelsProps) {
  const {
    cart,
    subtotal,
    tax,
    total,
    discount,
    calculatedDiscount,
    discountType,
    setDiscount,
    setDiscountType,
    redeemedOption,
    onRedeemReward,
    onClearRedemption,
    vatPercentage,
    currencyCode,
    updateQuantity,
    removeFromCart,
    onRequestClearCart,
    onCheckout,
    onHoldSale,
    heldSalesCount,
    onOpenHeldSales,
    isPrescriptionLocked,
    onEditPrescription,
    isResellerSale,
    setIsResellerSale,
    markupType,
    setMarkupType,
    updateUnitPrice,
    updateSpotSourcing,
    selectedCustomer,
    customers,
    loadingCustomers,
    onSelectCustomer,
    lineLimitNote,
  } = props;

  const sharedCartProps = {
    cart,
    subtotal,
    tax,
    total,
    discount,
    calculatedDiscount,
    discountType,
    setDiscount,
    setDiscountType,
    selectedCustomer,
    redeemedOption,
    onRedeemReward,
    onClearRedemption,
    vatPercentage,
    currencyCode,
    updateQuantity,
    removeFromCart,
    onRequestClearCart,
    onCheckout,
    onHoldSale,
    heldSalesCount,
    onOpenHeldSales,
    isPrescriptionLocked,
    onEditPrescription,
    isResellerSale,
    setIsResellerSale,
    markupType,
    setMarkupType,
    updateUnitPrice,
    updateSpotSourcing,
    lineLimitNote,
  };

  return (
    <>
      {/* Right: customer + cart, full page height (Desktop only) */}
      <div data-pos-cart-column="" className="hidden lg:flex lg:w-[380px] xl:w-[420px] shrink-0 flex-col bg-background border-l border-border overflow-hidden h-full">
        <POSCustomerSelector
          selectedCustomer={selectedCustomer}
          customers={customers}
          loadingCustomers={loadingCustomers}
          onSelectCustomer={onSelectCustomer}
          cartLength={cart.length}
        />
        <div className="flex-1 flex flex-col overflow-hidden">
          <POSCart {...sharedCartProps} />
        </div>
      </div>

      <POSMobileCartWrapper
        {...sharedCartProps}
      />
    </>
  );
}

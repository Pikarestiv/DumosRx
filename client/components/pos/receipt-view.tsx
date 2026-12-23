"use client";

import { useStore, type StoreProfile } from "@/lib/context/store-context";
import Barcode from "react-barcode";
import { RECEIPT_FOOTER_DEFAULT } from "@/lib/constants";
import { useFeatureGate } from "@/lib/hooks/use-feature-gate";
import { ReceiptPaperSize } from "@/lib/hooks/use-receipt-paper-size";
import { useUppercaseDisplayClass } from "@/lib/hooks/use-uppercase-display";
import { formatDateSafe } from "@/lib/utils/date-utils";

export interface ReceiptCustomer {
  name: string;
  phone?: string;
}

export interface ReceiptItem {
  id: string;
  parent_line_id?: string | null;
  name: string;
  quantity: number;
  unit_price: number;
  subtotal: number;
  device_labels?: string[];
}

export interface ReceiptTransaction {
  id: string;
  transactionNumber?: string;
  transaction_number?: string;
  date: string;
  cashier?: string;
  items: ReceiptItem[];
  customer: ReceiptCustomer | null;
  subtotal: number;
  tax: number;
  discount: number;
  total: number;
  paymentMethod: string;
  amountPaid: number;
  change: number;
  paymentSplits?: { method: string; amount: number; accountId?: string }[];
}

export type ReceiptDocumentType = "receipt" | "tax" | "quote";

interface ReceiptProps {
  transaction: ReceiptTransaction;
  // Thermal (80mm roll) is narrower and tighter than a standard-paper copy;
  // affects on-screen preview width too, not just the print @page size.
  paperSize?: ReceiptPaperSize;
  // "tax" reuses the exact same sale data as "receipt" - it's a print-time choice, not a persisted property of the sale - an…
  // Rationale: docs/CLIENT_COMMENTS.md#line-components-pos-receipt-view-tsx-L46
  documentType?: ReceiptDocumentType;
  // Settings renders this live against values the owner has typed but not yet
  // saved, which are not in the store context until they are.
  profileOverride?: Partial<StoreProfile>;
}

export function ReceiptView({
  transaction,
  paperSize = "a4",
  documentType = "receipt",
  profileOverride,
}: ReceiptProps) {
  const { storeProfile: savedProfile, vatPercentage } = useStore();
  const storeProfile = profileOverride
    ? { ...savedProfile, ...profileOverride }
    : savedProfile;
  const { canCustomizeTheme, canRemoveBranding } = useFeatureGate();
  const hidePoweredBy = canRemoveBranding && storeProfile?.hide_powered_by === 1;
  const isThermal = paperSize === "thermal";
  const rowTextClass = isThermal ? "text-xs" : "text-sm";
  const qtyColClass = isThermal ? "w-8" : "w-14";
  const priceColClass = isThermal ? "w-16" : "w-28";
  const totalColClass = isThermal ? "w-20" : "w-28";
  const capsClass = useUppercaseDisplayClass();

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat("en-NG", {
      style: "currency",
      currency: storeProfile?.currency?.replace(/[^A-Z]/g, "") || "NGN",
      minimumFractionDigits: 0,
    }).format(amount);
  };

  const showSubtotal = transaction.tax > 0 || transaction.discount > 0;
  const showAmountPaid =
    transaction.amountPaid !== transaction.total ||
    transaction.change > 0 ||
    transaction.paymentMethod === "credit";
  const showBarcode = storeProfile?.show_barcode_on_receipt !== 0;
  const footerMessage = storeProfile?.receipt_footer ?? RECEIPT_FOOTER_DEFAULT;

  const txnNo = transaction.transactionNumber || transaction.transaction_number;
  const shortId = transaction.id ? transaction.id.split("-")[0].toUpperCase() : "";
  const invoiceNo =
    documentType === "tax"
      ? (txnNo ? `INV-${txnNo.replace(/^TXN-/, "")}` : `INV-${shortId}`)
      : documentType === "quote"
        ? (txnNo ? `QTE-${txnNo.replace(/^TXN-/, "")}` : `QTE-${shortId}`)
        : (txnNo || `RCT-${shortId}`);
  const invoiceNoLabel =
    documentType === "tax"
      ? "Tax invoice no:"
      : documentType === "quote"
        ? "Quote no:"
        : "Receipt no:";

  return (
    <div
      className={
        isThermal
          ? "bg-white p-3 w-[80mm] text-black font-mono text-[11px] leading-tight"
          : "bg-white p-6 print:p-0 w-full text-black font-mono text-sm leading-tight"
      }
    >
      {/* Header */}
      <div className="text-center border-b border-black pb-4 mb-4">
        {(() => {
          const showLogo =
            canCustomizeTheme &&
            storeProfile?.show_logo_on_receipt === 1 &&
            !!storeProfile?.logo_url;
          const beside = showLogo && storeProfile?.receipt_logo_position === "beside";

          const logoImg = showLogo && storeProfile?.logo_url && (
            <img
              src={storeProfile.logo_url}
              alt="Store logo"
              className={
                beside
                  ? "h-10 w-10 object-contain filter grayscale shrink-0"
                  : "h-12 w-12 mx-auto object-contain mb-2 filter grayscale"
              }
            />
          );
          const nameBlock = (
            <div className={beside ? "text-left" : undefined}>
              <h2 className="text-xl font-bold uppercase">{storeProfile?.name}</h2>
              {storeProfile?.receipt_tagline && (
                <p className="italic">{storeProfile.receipt_tagline}</p>
              )}
            </div>
          );

          return beside ? (
            <div className="flex items-center justify-center gap-2 mb-1">
              {logoImg}
              {nameBlock}
            </div>
          ) : (
            <>
              {logoImg}
              {nameBlock}
            </>
          );
        })()}
        {storeProfile?.show_address_on_receipt === 1 && storeProfile?.address && (
          <p>{storeProfile.address}</p>
        )}
        {storeProfile?.show_phone_on_receipt === 1 && storeProfile?.phone && (
          <p>{storeProfile.phone}</p>
        )}
        {documentType === "tax" && storeProfile?.tax_number && (
          <p>Tax No: {storeProfile.tax_number}</p>
        )}
      </div>

      {documentType === "quote" && (
        <div className="text-center mb-4">
          <h3 className="text-lg font-bold uppercase tracking-widest border border-black inline-block px-4 py-1">
            Proforma Invoice
          </h3>
        </div>
      )}

      <div
        className={
          isThermal ? "mb-3 space-y-1" : "mb-3 grid grid-cols-2 gap-x-8 gap-y-1"
        }
      >
        <div className="flex justify-between">
          <span className="font-bold">{invoiceNoLabel}</span>
          <span>{invoiceNo}</span>
        </div>
        <div className="flex justify-between">
          <span className="font-bold">Customer:</span>
          <span>{transaction.customer?.name || "Walk-in Customer"}</span>
        </div>
        {transaction.customer?.phone && (
          <div className="flex justify-between">
            <span className="font-bold">Mobile:</span>
            <span>{transaction.customer.phone}</span>
          </div>
        )}
        <div className="flex justify-between">
          <span className="font-bold">Date:</span>
          <span>{formatDateSafe(transaction.date, "dd/MM/yyyy HH:mm", "")}</span>
        </div>
        {transaction.cashier && (
          <div className="flex justify-between">
            <span className="font-bold">Cashier:</span>
            <span className="uppercase">{transaction.cashier}</span>
          </div>
        )}
      </div>

      {/* Items Table */}
      <div className="border-b border-black pb-2 mb-2">
        <div
          className={`flex justify-between font-bold mb-2 border-b border-dashed border-black pb-1 ${rowTextClass}`}
        >
          <span className="flex-1 w-1/2">Item</span>
          <span className={`${qtyColClass} text-center`}>Qty</span>
          <span className={`${priceColClass} text-right`}>Price</span>
          <span className={`${totalColClass} text-right`}>Total</span>
        </div>
        {transaction.items.map((item) => (
          <div
            key={item.id}
            className={`flex justify-between mb-1 items-start ${rowTextClass} ${item.parent_line_id ? "pl-3 opacity-85" : ""}`}
          >
            <span className={`flex-1 w-1/2 break-words pr-2 leading-tight ${capsClass}`}>
              {item.parent_line_id ? `+ ${item.name}` : item.name}
              {item.device_labels?.map((label) => (
                <span key={label} className="block text-[0.85em] normal-case">{label}</span>
              ))}
            </span>
            <span className={`${qtyColClass} text-center`}>{item.quantity}</span>
            <span className={`${priceColClass} text-right`}>
              {formatCurrency(item.unit_price)}
            </span>
            <span className={`${totalColClass} text-right`}>
              {formatCurrency(item.subtotal)}
            </span>
          </div>
        ))}
      </div>

      {/* Footer / Totals */}
      <div className="space-y-1 pb-4 mb-4 border-b border-black">
        {showSubtotal && (
          <div className="flex justify-between">
            <span>Sub total:</span>
            <span>{formatCurrency(transaction.subtotal)}</span>
          </div>
        )}
        {transaction.tax > 0 && (
          <div className="flex justify-between">
            <span>Tax ({vatPercentage}%):</span>
            <span>{formatCurrency(transaction.tax)}</span>
          </div>
        )}
        {transaction.discount > 0 && (
          <div className="flex justify-between">
            <span>Discount:</span>
            <span>-{formatCurrency(transaction.discount)}</span>
          </div>
        )}
        <div
          className={`flex justify-between font-bold text-lg ${showSubtotal ? "pt-2 mt-1 border-t border-dashed border-black" : ""}`}
        >
          <span>Total:</span>
          <span>{formatCurrency(transaction.total)}</span>
        </div>
      </div>

      {documentType === "quote" ? (
        /* Nothing has been paid yet - no payment/change/barcode section,
         * just a plain disclaimer that this isn't a completed sale. */
        <div className="text-center text-xs italic mb-6 border border-dashed border-black p-2">
          Indicative pricing only - not a tax invoice. Prices may change
          before purchase.
        </div>
      ) : (
        <>
          {/* Payment details */}
          <div className="space-y-1 mb-6 text-xs">
            {transaction.paymentMethod === "mixed" && transaction.paymentSplits && (
              <>
                <div className="font-bold border-b border-dashed border-black pb-1 mb-1">
                  Payment Breakdown (MIXED)
                </div>
                {transaction.paymentSplits.map((split, i) => (
                  <div key={i} className="flex justify-between">
                    <span className="uppercase">{split.method}:</span>
                    <span>{formatCurrency(split.amount)}</span>
                  </div>
                ))}
              </>
            )}
            {!(transaction.paymentMethod === "mixed" && transaction.paymentSplits) && (
              <div className="flex justify-between">
                <span>Payment type:</span>
                <span className="uppercase font-bold">
                  {transaction.paymentMethod}
                </span>
              </div>
            )}

            {showAmountPaid && (
              <div className="flex justify-between font-bold mt-2 pt-2 border-t border-dashed border-black">
                <span>Total paid:</span>
                <span>{formatCurrency(transaction.amountPaid)}</span>
              </div>
            )}
            {transaction.change > 0 && (
              <div className="flex justify-between font-bold text-lg">
                <span>Change:</span>
                <span>{formatCurrency(transaction.change)}</span>
              </div>
            )}
            {transaction.total > transaction.amountPaid && (
              <div className="flex justify-between font-bold text-lg">
                <span>Balance due:</span>
                <span>{formatCurrency(transaction.total - transaction.amountPaid)}</span>
              </div>
            )}
          </div>

          {showBarcode && (
            <div className="flex flex-col items-center justify-center my-2 overflow-hidden">
              <Barcode
                value={txnNo || transaction.id}
                width={isThermal ? 1 : 1.2}
                height={isThermal ? 30 : 30}
                fontSize={isThermal ? 8 : 10}
                displayValue={false}
                background="transparent"
              />
            </div>
          )}
        </>
      )}

      <div className="text-center italic text-xs">
        {storeProfile?.receipt_header && <p>"{storeProfile.receipt_header}"</p>}
        {footerMessage !== "" && <p>{footerMessage}</p>}
      </div>

      {!hidePoweredBy && (
        <div className="text-center text-[10px] opacity-50 mt-2 not-italic">
          Powered by dumosrx.com
        </div>
      )}
    </div>
  );
}

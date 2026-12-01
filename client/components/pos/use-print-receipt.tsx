"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { printNode } from "@/lib/utils/print-node";
import {
  useReceiptPaperSize,
  type ReceiptPaperSize,
} from "@/lib/hooks/use-receipt-paper-size";
import { ReceiptView, ReceiptTransaction, ReceiptDocumentType } from "./receipt-view";

const THERMAL_PAGE_STYLE = `
  @page { size: 80mm auto; margin: 0; }
  body { margin: 0; padding: 0; background: #fff; }
`;

const A4_PAGE_STYLE = `
  @page { size: A4; margin: 10mm; }
  body { margin: 0; background: #fff; }
`;

// Renders the receipt off-screen (not display:none, that would carry over into the printed clone and hide it there too) an…
// Rationale: docs/CLIENT_COMMENTS.md#block-components-pos-use-print-receipt-tsx-L19
export function usePrintReceipt() {
  const containerRef = useRef<HTMLDivElement>(null);
  const [transaction, setTransaction] = useState<ReceiptTransaction | null>(
    null,
  );
  const [documentType, setDocumentType] = useState<ReceiptDocumentType>("receipt");
  const [overridePaperSize, setOverridePaperSize] =
    useState<ReceiptPaperSize | null>(null);
  const { paperSize } = useReceiptPaperSize();
  const effectivePaperSize = overridePaperSize ?? paperSize;

  const print = (
    txn: ReceiptTransaction,
    docType: ReceiptDocumentType = "receipt",
    paperSizeOverride?: ReceiptPaperSize,
  ) => {
    const targetPaperSize = paperSizeOverride ?? paperSize;
    setTransaction(txn);
    setDocumentType(docType);
    setOverridePaperSize(paperSizeOverride ?? null);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (containerRef.current) {
          printNode(
            containerRef.current,
            targetPaperSize === "thermal" ? THERMAL_PAGE_STYLE : A4_PAGE_STYLE,
          ).catch((err) => {
            console.error("[print] Failed to print receipt:", err);
            toast.error("Couldn't open the print dialog. Please try again.");
          });
        }
      });
    });
  };

  const portal = (
    <div
      aria-hidden="true"
      style={{ position: "fixed", left: -9999, top: -9999 }}
    >
      <div ref={containerRef}>
        {transaction && (
          <ReceiptView
            transaction={transaction}
            paperSize={effectivePaperSize}
            documentType={documentType}
          />
        )}
      </div>
    </div>
  );

  return { print, portal, paperSize };
}

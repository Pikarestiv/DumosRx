import { formatGeneratedStamp } from "@/lib/utils/date-utils";
import { RefObject } from "react";
import { toast } from "sonner";
import { ReportExportMenu } from "../report-export-menu";
import type { ReportAction } from "@/lib/hooks/use-report-center";
import { printNode } from "@/lib/utils/print-node";
import { downloadBlob } from "@/lib/utils/download-blob";
// Type-only: the component itself is loaded lazily in the handler below,
// since daily-close-pdf.tsx statically imports @react-pdf/renderer.
import type { DailyClosePdf } from "./daily-close-pdf";

interface DailyCloseActionsProps {
  exportToCSV: () => void;
  printRef: RefObject<HTMLDivElement | null>;
  pdfInput: Omit<
    React.ComponentProps<typeof DailyClosePdf>,
    "generatedAt"
  >;
}

export function DailyCloseActions({
  exportToCSV,
  printRef,
  pdfInput,
}: DailyCloseActionsProps) {
  const handlePrint = () => {
    if (printRef.current) {
      printNode(printRef.current).catch((err) => {
        console.error("[print] Failed to print daily close:", err);
        toast.error("Couldn't open the print dialog. Please try again.");
      });
    }
  };

  // @react-pdf/renderer and the PDF document are both pulled in on demand:
  // Rationale: docs/CLIENT_COMMENTS.md#line-components-reports-daily-close-daily-close-actions-tsx-L41
  const handleDownloadPdf = async () => {
    const [{ pdf }, { DailyClosePdf }] = await Promise.all([
      import("@react-pdf/renderer"),
      import("./daily-close-pdf"),
    ]);
    const blob = await pdf(
      <DailyClosePdf
        {...pdfInput}
        generatedAt={formatGeneratedStamp()}
      />,
    ).toBlob();
    downloadBlob(blob, `DailyClose_${pdfInput.reportDate}.pdf`);
  };

  const run = (action: ReportAction) => {
    if (action === "print") handlePrint();
    else if (action === "csv") exportToCSV();
    else void handleDownloadPdf();
  };

  return <ReportExportMenu isExporting={false} onExport={run} />;
}

import { formatGeneratedStamp } from "@/lib/utils/date-utils";

export interface ReportPdfInput {
  storeName: string;
  title: string;
  subtitle?: string;
  /** Optional caveat about the figures (e.g. a filtered P&L excluding
   * expenses), rendered under the subtitle in the document header. */
  note?: string;
  headers: string[];
  rows: Record<string, unknown>[];
  columnFlex?: number[];
}

export class PdfGenerationCancelledError extends Error {
  constructor() {
    super("PDF generation cancelled");
    this.name = "PdfGenerationCancelledError";
  }
}

// Runs the (main-thread-blocking) PDF render in a Web Worker so a large report doesn't freeze the UI or trigger the browser's "page unresponsi…
// Rationale: docs/CLIENT_LIB_COMMENTS.md#utils-report-pdfx-L22
export async function generateReportPdfBlob(
  input: ReportPdfInput,
  signal?: AbortSignal,
): Promise<Blob> {
  const generatedAt = formatGeneratedStamp();

  try {
    return await generateReportPdfBlobInWorker({ ...input, generatedAt }, signal);
  } catch (error) {
    if (error instanceof PdfGenerationCancelledError) throw error;
    console.error(
      "PDF worker unavailable, falling back to main-thread render:",
      error,
    );
    // Imported here rather than at the top of the file:
    // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-utils-report-pdf-tsx-L38
    const [{ pdf }, { ReportPdfDocument }] = await Promise.all([
      import("@react-pdf/renderer"),
      import("@/components/reports/pdf/report-pdf-document"),
    ]);
    const doc = <ReportPdfDocument {...input} generatedAt={generatedAt} />;
    return pdf(doc).toBlob();
  }
}

function generateReportPdfBlobInWorker(
  input: ReportPdfInput & { generatedAt: string },
  signal?: AbortSignal,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(
      new URL("../workers/report-pdf.worker.ts", import.meta.url),
    );

    const onAbort = () => {
      worker.terminate();
      reject(new PdfGenerationCancelledError());
    };
    if (signal) {
      if (signal.aborted) return onAbort();
      signal.addEventListener("abort", onAbort);
    }

    worker.onmessage = (event: MessageEvent) => {
      signal?.removeEventListener("abort", onAbort);
      worker.terminate();
      if (event.data?.ok) resolve(event.data.blob as Blob);
      else reject(new Error(event.data?.error || "PDF generation failed"));
    };
    worker.onerror = (event) => {
      signal?.removeEventListener("abort", onAbort);
      worker.terminate();
      reject(event.error || new Error("PDF worker error"));
    };
    worker.postMessage(input);
  });
}

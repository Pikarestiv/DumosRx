import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, renderHook, screen, act, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { useTimeFormatPreference } from "@/lib/store/use-time-format-preference";
import { busiestWindows } from "@/lib/utils/analytics-insights";

const pdfStamps = vi.hoisted(() => [] as string[]);

vi.mock("@react-pdf/renderer", () => ({
  pdf: (doc: ReactElement<{ generatedAt: string }>) => {
    pdfStamps.push(doc.props.generatedAt);
    return { toBlob: () => Promise.resolve(new Blob(["%PDF"])) };
  },
  Document: () => null, Page: () => null, Text: () => null, View: () => null,
  StyleSheet: { create: (s: unknown) => s },
}));
vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeProfile: { name: "Pikalocal Store", currency: "NGN" }, vatPercentage: 0 }),
}));
vi.mock("@/lib/utils/download-blob", () => ({ downloadBlob: vi.fn(() => 100), openBlobForPrint: vi.fn() }));
vi.mock("@/lib/hooks/use-feature-gate", () => ({
  useFeatureGate: () => ({ canCustomizeTheme: false, canRemoveBranding: false }),
}));
vi.mock("react-barcode", () => ({ default: () => null }));

const initialPreference = useTimeFormatPreference.getInitialState();
const NOW = new Date(2026, 11, 22, 13, 43, 7);

beforeEach(() => {
  localStorage.clear();
  useTimeFormatPreference.setState(initialPreference, true);
  pdfStamps.length = 0;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => vi.useRealTimers());

const use24h = () => useTimeFormatPreference.getState().setTimeFormat("24h");

describe.each([
  ["12h", "22 Dec 2026, 01:43 PM"],
  ["24h", "22 Dec 2026, 13:43"],
] as const)("PDF generated stamps in %s mode", (mode, expected) => {
  beforeEach(() => {
    if (mode === "24h") use24h();
  });

  it("stamps report PDFs", async () => {
    const { generateReportPdfBlob } = await import("@/lib/utils/report-pdf");
    await generateReportPdfBlob({ storeName: "S", title: "Sales", headers: ["A"], rows: [] });
    expect(pdfStamps).toEqual([expected]);
  });

  it("stamps purchase order PDFs", async () => {
    const { usePoPdfDownload } = await import("@/components/procurement/use-po-pdf-download");
    const po = { id: "abcd-1", supplier_id: null, status: "draft", type: "order", total_amount: 0, created_at: NOW.toISOString(), vendor_name: "Emzor", payment_status: "unpaid", amount_paid: 0, items: [] };
    const { result } = renderHook(() => usePoPdfDownload(po));
    await act(() => result.current.download());
    expect(pdfStamps).toEqual([expected]);
  });

  it("stamps daily close PDFs", async () => {
    const { DailyCloseActions } = await import("@/components/reports/daily-close/daily-close-actions");
    const pdfInput = { storeName: "S", reportDate: "2026-12-22" } as Parameters<typeof DailyCloseActions>[0]["pdfInput"];
    render(<DailyCloseActions exportToCSV={vi.fn()} printRef={{ current: null }} pdfInput={pdfInput} />);
    fireEvent.pointerDown(screen.getByRole("button", { name: /export/i }), { button: 0, ctrlKey: false, pointerType: "mouse" });
    fireEvent.click(await screen.findByRole("menuitem", { name: /Download PDF/ }));
    await waitFor(() => expect(pdfStamps).toEqual([expected]));
  });
});

describe("receipt date", () => {
  const renderReceipt = async () => {
    const { ReceiptView } = await import("@/components/pos/receipt-view");
    render(
      <ReceiptView
        paperSize="thermal"
        transaction={{ id: "t1", date: NOW.toISOString(), customer: null, items: [], subtotal: 0, tax: 0, discount: 0, total: 0, paymentMethod: "cash", amountPaid: 0, change: 0 }}
      />,
    );
  };

  it("prints 12-hour time by default", async () => {
    await renderReceipt();
    expect(screen.getByText("22/12/2026 01:43 PM")).toBeTruthy();
  });

  it("prints 24-hour time when chosen", async () => {
    use24h();
    await renderReceipt();
    expect(screen.getByText("22/12/2026 13:43")).toBeTruthy();
  });
});

describe("busiest-times labels", () => {
  const hours = [
    { hour: 0, sales: 1, total: 10 },
    { hour: 13, sales: 2, total: 20 },
    { hour: 22, sales: 1, total: 30 },
  ];

  it("reads in 12-hour time by default, with midnight as 12:00 AM", () => {
    expect(busiestWindows(hours).map((w) => w.label)).toEqual([
      "12:00 AM – 03:00 AM",
      "12:00 PM – 03:00 PM",
      "09:00 PM – 12:00 AM",
    ]);
  });

  it("keeps the 24-hour clock ranges when chosen", () => {
    use24h();
    expect(busiestWindows(hours).map((w) => w.label)).toEqual(["00:00–03:00", "12:00–15:00", "21:00–24:00"]);
  });
});

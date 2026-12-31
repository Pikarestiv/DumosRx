import { formatDateSafe, formatDateToDDMMYYYY, parseLocalDateOnly } from "@/lib/utils/date-utils";
import { formatKnownMoney } from "@/lib/utils/sale-line-profit";
import { roundMoney } from "@/lib/utils/pos-calculations";
import { dailyCloseReportSections, type DailyCloseReportInput } from "@/lib/utils/daily-close-report-sections";

export interface DailyCloseCSVExportParams extends DailyCloseReportInput {
  reportDate: string;
  topSellingMeds: Array<{ name: string; quantity: number; revenue: number }>;
}

export function dailyCloseCsvText({ reportDate, topSellingMeds, ...input }: DailyCloseCSVExportParams): string {
  const rows: (string | number)[][] = [
    ["Daily Close Report", formatDateSafe(parseLocalDateOnly(reportDate), "dd/MM/yyyy", reportDate)],
    ["Generated", formatDateToDDMMYYYY(new Date())],
  ];
  for (const section of dailyCloseReportSections(input)) {
    rows.push([], [section.title]);
    for (const row of section.rows) rows.push([row.account ? `  - ${row.label}` : row.label, formatKnownMoney(row.amount, (n) => String(roundMoney(n)))]);
    if (section.note) rows.push([section.note]);
  }
  rows.push([], ["Highest Selling Products"], ["Product", "Qty Sold", "Revenue"]);
  for (const med of topSellingMeds) rows.push([med.name, med.quantity, roundMoney(med.revenue)]);

  return rows
    .map((row) =>
      row
        .map((cell) => {
          const s = String(cell ?? "");
          return s.includes(",") || s.includes('"') || s.includes("\n") ? `"${s.replace(/"/g, '""')}"` : s;
        })
        .join(","),
    )
    .join("\n");
}

export function exportDailyCloseToCSV(params: DailyCloseCSVExportParams): void {
  const blob = new Blob([dailyCloseCsvText(params)], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Daily_Close_Report_${params.reportDate}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

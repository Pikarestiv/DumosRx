import { Document, Page, Text, View, StyleSheet } from "@react-pdf/renderer";
import { formatKnownMoney } from "@/lib/utils/sale-line-profit";
import { formatDateSafe, parseLocalDateOnly } from "@/lib/utils/date-utils";
import { dailyCloseReportSections, type DailyCloseReportInput } from "@/lib/utils/daily-close-report-sections";

const styles = StyleSheet.create({
  page: { padding: 40, fontSize: 10, fontFamily: "Helvetica", color: "#1a1a1a" },
  storeName: { fontSize: 16, fontWeight: 700, marginBottom: 2 },
  title: { fontSize: 13, fontWeight: 700, marginTop: 14 },
  subtitle: { fontSize: 10, color: "#666", marginTop: 2, marginBottom: 12 },
  sectionTitle: { fontSize: 11, fontWeight: 700, marginTop: 14, marginBottom: 4 },
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderColor: "#eee",
  },
  totalRow: { fontWeight: 700 },
  note: { fontSize: 8, color: "#666", marginTop: 4 },
});

const pdfMoney =(currency: string | undefined, n: number) =>
  `${n < 0 ? "-" : ""}${currency || "NGN"} ${Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

export interface DailyClosePdfProps extends DailyCloseReportInput {
  storeName: string;
  reportDate: string;
  currencyCode?: string;
  topSellingMeds: { name: string; quantity: number; revenue: number }[];
  generatedAt: string;
}

export function DailyClosePdf({ storeName, reportDate, currencyCode, topSellingMeds, generatedAt, ...input }: DailyClosePdfProps) {
  const money = (n: number) => pdfMoney(currencyCode, n);
  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <Text style={styles.storeName}>{storeName}</Text>
        <Text style={styles.title}>Daily Close Report</Text>
        <Text style={styles.subtitle}>
          {formatDateSafe(parseLocalDateOnly(reportDate), "EEE dd/MM/yyyy", reportDate)}, generated {generatedAt}
        </Text>

        {dailyCloseReportSections(input).map((section) => (
          <View key={section.title}>
            <Text style={styles.sectionTitle}>{section.title}</Text>
            {section.rows.map((row, i) => (
              <View style={row.total ? [styles.row, styles.totalRow] : styles.row} key={`${section.title}-${i}`}>
                <Text>{row.account ? `    ${row.label}` : row.label}</Text>
                <Text>{formatKnownMoney(row.amount, money)}</Text>
              </View>
            ))}
            {section.note && <Text style={styles.note}>{section.note}</Text>}
          </View>
        ))}

        {topSellingMeds.length > 0 && (
          <>
            <Text style={styles.sectionTitle}>Highest Selling Products</Text>
            {topSellingMeds.map((med, i) => (
              <View style={styles.row} key={i}>
                <Text>
                  {med.name} × {med.quantity}
                </Text>
                <Text>{money(med.revenue)}</Text>
              </View>
            ))}
          </>
        )}
      </Page>
    </Document>
  );
}

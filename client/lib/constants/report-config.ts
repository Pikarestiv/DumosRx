import {
  fetchSalesReportData,
  fetchStockBatchReportData,
  fetchProfitLossReportData,
  fetchCustomerReportData,
  fetchExpensesReportData,
  fetchTopSellersReportData,
} from "@/lib/db/queries/reports";
import {
  fetchLowStockReportData,
  fetchNearExpiryReportData,
  fetchPrescriptionsDispensedReportData,
  fetchReturnsReportData,
  fetchStockAdjustmentsReportData,
  fetchVatReportData,
} from "@/lib/db/queries/reports-extended";

export const SALES_TRANSACTION_COLUMN = "Transaction #";

export interface ReportConfigEntry {
  label: string;
  filenamePrefix: string;
  fetch: (...args: never[]) => Promise<Record<string, unknown>[]>;
  headers: string[];
  columnFlex?: number[];
  dateColumns: string[];
  dateTimeColumns?: string[];
  nameColumns?: string[];
  costColumns?: string[];
  moneyColumns?: string[];
  totalColumns?: string[];
  wideColumns?: string[];
  takesDateRange: boolean;
  takesSalesFilters: boolean;
}

const config = <T extends Record<string, ReportConfigEntry>>(entries: T) => entries;

export const REPORT_CONFIG = config({
  sales: {
    label: "Sales Report",
    filenamePrefix: "Sales_Report",
    fetch: fetchSalesReportData,
    headers: [SALES_TRANSACTION_COLUMN, "Date", "Items", "Customer", "Cashier", "Payment Method", "Subtotal", "Tax", "Discount", "Total", "Refunded", "Net Total", "Status"],
    columnFlex: [1.8, 1.5, 2.4, 1.3, 1.2, 1, 1, 0.8, 1, 1, 1, 1, 1],
    dateColumns: [],
    dateTimeColumns: ["Date"],
    nameColumns: ["Items"],
    moneyColumns: ["Subtotal", "Tax", "Discount", "Total", "Paid by Method", "Refunded", "Net Total"],
    totalColumns: ["Subtotal", "Tax", "Discount", "Total", "Paid by Method", "Refunded", "Net Total"],
    wideColumns: ["Items"],
    takesDateRange: true,
    takesSalesFilters: true,
  },
  stock_batches: {
    label: "Inventory Valuation Report",
    filenamePrefix: "Inventory_Valuation_Report",
    fetch: () => fetchStockBatchReportData(),
    headers: ["Product", "Generic Name", "Form", "Strength", "Stock Qty", "Reorder Level", "Cost Price", "Selling Price", "Stock Value", "Nearest Expiry"],
    dateColumns: ["Nearest Expiry"],
    nameColumns: ["Product"],
    costColumns: ["Cost Price", "Stock Value"],
    moneyColumns: ["Cost Price", "Selling Price", "Stock Value"],
    totalColumns: ["Stock Qty", "Stock Value"],
    takesDateRange: false,
    takesSalesFilters: false,
  },
  "profit-loss": {
    label: "Profit & Loss",
    filenamePrefix: "ProfitLoss",
    fetch: fetchProfitLossReportData,
    headers: ["Month", "Revenue", "COGS", "Revenue Without Cost", "Gross Profit", "Expenses", "Net Profit", "Margin %"],
    dateColumns: [],
    moneyColumns: ["Revenue", "COGS", "Revenue Without Cost", "Gross Profit", "Expenses", "Net Profit"],
    totalColumns: ["Revenue", "COGS", "Revenue Without Cost", "Gross Profit", "Expenses", "Net Profit"],
    takesDateRange: true,
    takesSalesFilters: true,
  },
  customers: {
    label: "Customer Report",
    filenamePrefix: "Customer_Report",
    fetch: () => fetchCustomerReportData(),
    headers: ["Name", "Phone", "Email", "Loyalty Points", "Outstanding Balance", "Credit Limit", "Total Purchases", "Total Spent", "Last Purchase"],
    dateColumns: ["Last Purchase"],
    moneyColumns: ["Outstanding Balance", "Credit Limit", "Total Spent"],
    totalColumns: ["Loyalty Points", "Outstanding Balance", "Total Purchases", "Total Spent"],
    takesDateRange: false,
    takesSalesFilters: false,
  },
  expenses: {
    label: "Expenses Report",
    filenamePrefix: "Expenses",
    fetch: fetchExpensesReportData,
    headers: ["Date", "Category", "Description", "Vendor", "Amount", "Payment Method", "Reference"],
    dateColumns: ["Date"],
    moneyColumns: ["Amount"],
    totalColumns: ["Amount"],
    takesDateRange: true,
    takesSalesFilters: false,
  },
  top_sellers: {
    label: "Top Sellers Report",
    filenamePrefix: "Top_Sellers",
    fetch: fetchTopSellersReportData,
    headers: ["Product", "Category", "Qty Sold", "Revenue", "Avg Price"],
    dateColumns: [],
    moneyColumns: ["Revenue", "Avg Price"],
    totalColumns: ["Qty Sold", "Revenue"],
    nameColumns: ["Product", "Category"],
    takesDateRange: true,
    takesSalesFilters: true,
  },
  near_expiry: {
    label: "Near-expiry & Expired Report",
    filenamePrefix: "Near_Expiry",
    fetch: () => fetchNearExpiryReportData(),
    headers: ["Product", "Batch", "Expiry Date", "Status", "Qty", "Cost Value"],
    dateColumns: ["Expiry Date"],
    nameColumns: ["Product"],
    costColumns: ["Cost Value"],
    moneyColumns: ["Cost Value"],
    totalColumns: ["Qty", "Cost Value"],
    takesDateRange: false,
    takesSalesFilters: false,
  },
  low_stock: {
    label: "Low Stock & Reorder Report",
    filenamePrefix: "Low_Stock",
    fetch: () => fetchLowStockReportData(),
    headers: ["Product", "Status", "In Stock", "Reorder Level", "Short By", "Max Stock", "Suggested Order Qty", "Unit"],
    dateColumns: [],
    totalColumns: ["Short By", "Suggested Order Qty"],
    nameColumns: ["Product"],
    takesDateRange: false,
    takesSalesFilters: false,
  },
  stock_adjustments: {
    label: "Stock Adjustments Report",
    filenamePrefix: "Stock_Adjustments",
    fetch: fetchStockAdjustmentsReportData,
    headers: ["Date", "Product", "Change", "Value", "Reason", "Source", "By"],
    dateColumns: [],
    dateTimeColumns: ["Date"],
    nameColumns: ["Product"],
    costColumns: ["Value"],
    moneyColumns: ["Value"],
    totalColumns: ["Change", "Value"],
    wideColumns: ["Reason"],
    takesDateRange: true,
    takesSalesFilters: false,
  },
  returns: {
    label: "Returns & Refunds Report",
    filenamePrefix: "Returns_Refunds",
    fetch: fetchReturnsReportData,
    headers: ["Date", "Sale #", "Items", "Refunded", "Reason", "Processed By"],
    dateColumns: [],
    dateTimeColumns: ["Date"],
    nameColumns: ["Items"],
    moneyColumns: ["Refunded"],
    totalColumns: ["Refunded"],
    wideColumns: ["Items"],
    takesDateRange: true,
    takesSalesFilters: false,
  },
  vat: {
    label: "VAT Summary",
    filenamePrefix: "VAT_Summary",
    fetch: fetchVatReportData,
    headers: ["Month", "Sales incl. VAT", "VAT Collected", "VAT Refunded", "Net VAT"],
    dateColumns: [],
    moneyColumns: ["Sales incl. VAT", "VAT Collected", "VAT Refunded", "Net VAT"],
    totalColumns: ["Sales incl. VAT", "VAT Collected", "VAT Refunded", "Net VAT"],
    takesDateRange: true,
    takesSalesFilters: false,
  },
  prescriptions_dispensed: {
    label: "Prescriptions Dispensed Report",
    filenamePrefix: "Prescriptions_Dispensed",
    fetch: fetchPrescriptionsDispensedReportData,
    headers: ["Dispensed", "Rx #", "Patient", "Doctor", "Items", "Entered By", "Total"],
    dateColumns: [],
    dateTimeColumns: ["Dispensed"],
    nameColumns: ["Items"],
    moneyColumns: ["Total"],
    totalColumns: ["Total"],
    wideColumns: ["Items"],
    takesDateRange: true,
    takesSalesFilters: false,
  },
});

export type ReportId = keyof typeof REPORT_CONFIG;

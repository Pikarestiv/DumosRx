const CATEGORY_LABELS = new Map<string, string>([
  ["Sales & POS", "Sales & checkout"],
  ["Inventory & Stock", "Inventory & stock"],
  ["Customers & Loyalty", "Customers & loyalty"],
  ["Reports & Activity", "Reports & activity"],
  ["Staff & Groups", "Staff & roles"],
  ["Store & Settings", "Branch & settings"],
]);

const SHORT_LABELS = new Map<string, string>([
  ["override_price", "Change price at checkout"],
  ["void_refund_sales", "Void or refund sales"],
  ["hold_sales", "Hold and resume a sale"],
  ["reprint_receipt", "Reprint or resend a receipt"],
  ["run_daily_close", "Run end-of-day close"],
  ["export_reports", "Export or print reports"],
  ["view_dashboard", "View dashboard"],
  ["manage_roles_permissions", "Manage roles"],
  ["manage_store_settings", "Manage branch settings"],
  ["manage_billing", "Manage billing"],
  ["view_financial_reports", "View financial reports (profit & margins)"],
  ["backup_restore_data", "Back up or restore this device"],
  ["manage_device_settings", "Manage this device's settings"],
]);

export function categoryLabel(category: string): string {
  return CATEGORY_LABELS.get(category) ?? category;
}

function sentenceCase(label: string): string {
  return label.charAt(0) + label.slice(1).replace(/\b([A-Z])([a-z])/g, (_, first: string, rest: string) => first.toLowerCase() + rest);
}

export function permissionLabel(key: string, catalogLabel: string): string {
  return SHORT_LABELS.get(key) ?? sentenceCase(catalogLabel);
}

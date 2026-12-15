export function resolveReportsTab(
  tabParam: string,
  canViewReports: boolean,
  defaultTab: string,
  canViewBranches = false,
): string {
  if (tabParam === "daily_close") return "daily_close";
  if (canViewBranches && tabParam === "branches") return "branches";
  if (canViewReports && tabParam === "analytics") return "analytics";
  if (canViewReports && tabParam === "reports") return "reports";
  return defaultTab;
}

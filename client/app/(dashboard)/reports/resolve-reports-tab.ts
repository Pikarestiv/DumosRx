export function resolveReportsTab(
  tabParam: string,
  canViewReports: boolean,
  defaultTab: string,
  canViewBranches = false,
): string {
  const canViewAnalytics = canViewReports || canViewBranches;
  if (tabParam === "daily_close") return "daily_close";
  if (canViewBranches && tabParam === "branches") return "analytics";
  if (canViewAnalytics && tabParam === "analytics") return "analytics";
  if (canViewReports && tabParam === "reports") return "reports";
  return defaultTab;
}

export function resolveReportsTab(
  tabParam: string,
  canViewReports: boolean,
  defaultTab: string | null,
  canViewBranches = false,
): string | null {
  const canViewAnalytics = canViewReports || canViewBranches;
  if (canViewReports && tabParam === "daily_close") return "daily_close";
  if (canViewBranches && tabParam === "branches") return "analytics";
  if (canViewAnalytics && tabParam === "analytics") return "analytics";
  if (canViewReports && tabParam === "reports") return "reports";
  return defaultTab;
}

export function defaultReportsTab(canViewReports: boolean, canViewBranches: boolean): string | null {
  if (canViewReports) return "reports";
  return canViewBranches ? "analytics" : null;
}

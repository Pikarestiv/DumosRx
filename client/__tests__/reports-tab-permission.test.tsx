import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

// "view_reports" answers "does the Report Center / Analytics half of the Reports page exist for this role at all".
// Rationale: docs/CLIENT_COMMENTS.md#block-__tests__-reports-tab-permission-test-tsx-L4

const hasPermission = vi.fn((_key: string) => true);
const push = vi.fn();
let tabParam: string | null = null;

vi.mock("@/lib/hooks/use-permissions", () => ({
  useHasPermission: (key: string) => hasPermission(key),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => ({ get: () => tabParam }),
}));
vi.mock("next/dynamic", () => ({
  default: () => function AnalyticsStub() {
    return <div>analytics-panel</div>;
  },
}));
vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ t: (s: string) => s, storeType: "retail" }),
}));
vi.mock("@/lib/context/auth-context", () => ({
  useAuth: () => ({ isAdmin: false }),
}));
vi.mock("@/components/dashboard/locked-module-overlay", () => ({
  LockedModuleOverlay: () => null,
}));
vi.mock("@/components/reports/report-center", () => ({
  ReportCenter: () => <div>report-center-panel</div>,
}));
vi.mock("@/components/reports/daily-close/day-closes-view", () => ({
  DayClosesView: () => <div>daily-close-panel</div>,
}));

import ReportsPage from "@/app/(dashboard)/reports/page";

function deny(...denied: string[]) {
  hasPermission.mockImplementation((key: string) => !denied.includes(key));
}

describe("Reports page view_reports permission", () => {
  beforeEach(() => {
    hasPermission.mockReset();
    hasPermission.mockImplementation(() => true);
    push.mockReset();
    tabParam = null;
  });

  it("checks the view_reports key specifically", () => {
    render(<ReportsPage />);
    expect(hasPermission).toHaveBeenCalledWith("view_reports");
  });

  it("offers All reports and Analytics with the key", () => {
    render(<ReportsPage />);
    expect(screen.queryByRole("tab", { name: "All reports" })).not.toBeNull();
    expect(screen.queryByRole("tab", { name: "Analytics" })).not.toBeNull();
    expect(screen.queryByText("report-center-panel")).not.toBeNull();
  });

  it("hides both tabs without view_reports, keeping Daily Close", () => {
    deny("view_reports", "manage_store_settings");
    render(<ReportsPage />);
    expect(screen.queryByRole("tab", { name: "All reports" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Analytics" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Daily close" })).not.toBeNull();
    expect(screen.queryByText("daily-close-panel")).not.toBeNull();
  });

  it("falls back to Daily Close on ?tab=reports without the key", () => {
    deny("view_reports");
    tabParam = "reports";
    render(<ReportsPage />);
    expect(screen.queryByText("report-center-panel")).toBeNull();
    expect(screen.queryByText("daily-close-panel")).not.toBeNull();
  });

  it("falls back to Daily Close on ?tab=analytics without the key", () => {
    deny("view_reports", "manage_store_settings");
    tabParam = "analytics";
    render(<ReportsPage />);
    expect(screen.queryByText("analytics-panel")).toBeNull();
    expect(screen.queryByText("daily-close-panel")).not.toBeNull();
  });

  it("opens Analytics on ?tab=analytics with the key", () => {
    tabParam = "analytics";
    render(<ReportsPage />);
    expect(screen.queryAllByText("analytics-panel").length).toBeGreaterThan(0);
  });

  it("opens an old ?tab=branches bookmark on Analytics, where Branches now lives", () => {
    tabParam = "branches";
    render(<ReportsPage />);
    expect(screen.queryByText("Branches")).toBeNull();
    expect(screen.getByRole("tab", { name: /Analytics/ }).getAttribute("data-state")).toBe("active");
    expect(screen.getAllByText("analytics-panel")).toHaveLength(2);
  });

  it("keeps Branches reachable for a branch manager without view_reports", () => {
    deny("view_reports");
    tabParam = "branches";
    render(<ReportsPage />);
    expect(screen.getByRole("tab", { name: /Analytics/ }).getAttribute("data-state")).toBe("active");
    expect(screen.getAllByText("analytics-panel")).toHaveLength(1);
  });

  it("drops Analytics entirely for a role with neither key", () => {
    deny("view_reports", "manage_store_settings");
    tabParam = "branches";
    render(<ReportsPage />);
    expect(screen.queryByRole("tab", { name: /Analytics/ })).toBeNull();
    expect(screen.queryByText("daily-close-panel")).not.toBeNull();
  });
});

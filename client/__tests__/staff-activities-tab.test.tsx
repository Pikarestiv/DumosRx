import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import initSqlJs, { type Database } from "sql.js";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));
const permission = vi.hoisted(() => ({ viewAll: true }));
vi.mock("@/lib/hooks/use-permissions", () => ({ useHasPermission: () => permission.viewAll }));
vi.mock("@/lib/context/store-context", () => ({ useStore: () => ({ storeProfile: { name: "Pikalocal Store" } }) }));

import { StaffActivitiesTab } from "@/components/settings/staff/staff-activities-tab";
import { useTimeFormatPreference } from "@/lib/store/use-time-format-preference";

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

describe("Staff activity log", () => {
  let db: Database;

  beforeAll(async () => {
    const core = await import("@/lib/db/core");
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    core.__setDatabaseForTesting(db);
    core.setActiveStoreId("store-a");
  });

  beforeEach(() => {
    localStorage.clear();
    useTimeFormatPreference.setState(useTimeFormatPreference.getInitialState(), true);
    permission.viewAll = true;
    db.run("DELETE FROM audit_logs; DELETE FROM users;");
    db.run(`INSERT INTO users (id, first_name, last_name, username, role) VALUES ('u1', 'Ada', 'Obi', 'ada', 'sales_staff')`);
  });

  const insertLog = (id: string, action: string, table: string | null, createdAt: string) =>
    db.run(
      "INSERT INTO audit_logs (id, user_id, action, table_name, record_id, store_id, created_at) VALUES (?, 'u1', ?, ?, 'r1', 'store-a', ?)",
      [id, action, table, createdAt],
    );

  const renderTab = () =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
        <StaffActivitiesTab />
      </QueryClientProvider>,
    );

  it("shows the last 7 days grouped by day, with the action type and who did it", async () => {
    insertLog("today", "LOGIN", "users", hoursAgo(0));
    insertLog("old", "INSERT", "sales", hoursAgo(24 * 10));

    renderTab();

    expect(await screen.findByText("TODAY")).toBeTruthy();
    expect(screen.getByText("Sign-in")).toBeTruthy();
    expect(screen.getByText("Ada Obi")).toBeTruthy();
    expect(screen.getByText("Showing 1–1 of 1")).toBeTruthy();
    expect(screen.queryByText("Sale")).toBeNull();
  });

  it("shows each row's time in the default 12-hour format on one line", async () => {
    const yesterdayAfternoon = new Date();
    yesterdayAfternoon.setDate(yesterdayAfternoon.getDate() - 1);
    yesterdayAfternoon.setHours(15, 34, 0, 0);
    insertLog("pm", "LOGIN", "users", yesterdayAfternoon.toISOString());

    renderTab();

    const time = (await screen.findByText("03:34 PM")).closest("time");
    expect(time?.getAttribute("dateTime")).toBe(yesterdayAfternoon.toISOString());
    expect(time?.className).toContain("whitespace-nowrap");
  });

  it("loads 25 at a time instead of paging", async () => {
    for (let i = 0; i < 30; i++) insertLog(`s${i}`, "INSERT", "sales", hoursAgo(1 + i * 0.01));

    renderTab();

    expect(await screen.findByText("Showing 1–25 of 30")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Load more" }));
    await waitFor(() => expect(screen.getByText("Showing 1–30 of 30")).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();
  });

  it("keeps people without view_activity_log on staff-account changes, with no action filter", async () => {
    permission.viewAll = false;
    insertLog("staff", "UPDATE", "users", hoursAgo(1));
    insertLog("sale", "INSERT", "sales", hoursAgo(1));

    renderTab();

    const footer = await screen.findByText("Showing 1–1 of 1");
    expect(footer).toBeTruthy();
    expect(within(document.body).queryByText("Sale")).toBeNull();
    expect(screen.queryByRole("button", { name: /Action:/ })).toBeNull();
  });
});

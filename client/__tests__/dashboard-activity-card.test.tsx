import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Database } from "sql.js";
import {
  activityDayLabel,
  describeDashboardActivity,
  groupByDay,
  type ActivityFormatters,
} from "@/lib/utils/dashboard-activity-display";
import type { DashboardActivity } from "@/lib/types/dashboard-activity";

const ORIGINAL_TZ = process.env.TZ;
process.env.TZ = "Africa/Lagos";

vi.mock("idb-keyval", () => ({ get: vi.fn(() => Promise.resolve(undefined)), set: vi.fn(() => Promise.resolve(undefined)) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const auth = vi.hoisted(() => ({
  current: {
    user: { id: "u-owner", role: "store_owner" } as { id: string; role: string },
    permissionGroup: null as { userId: string; permissions: string[] } | null,
  },
}));
vi.mock("@/lib/context/auth-context", () => ({ useAuth: () => auth.current }));
vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeProfile: { id: "s1", currency: "NGN", uppercase_display_enabled: 0 }, storeType: "supermarket" }),
}));

const fmt: ActivityFormatters = { name: (v) => v.toUpperCase(), money: (n) => `N${n.toLocaleString()}` };
const row = (fields: Partial<DashboardActivity> & Pick<DashboardActivity, "activity_type">): DashboardActivity => ({
  id: "0f9a8b7c-6d5e-4f3a-9b2c-1d0e9f8a7b6c",
  transaction_number: "TXN-20261229-0042",
  po_number: "PO-AAAA1111",
  created_at: "2026-12-29T13:48:00.000Z",
  ...fields,
});

afterAll(() => {
  process.env.TZ = ORIGINAL_TZ;
});

describe("recent activity day labels", () => {
  const now = new Date("2026-12-29T10:00:00+01:00");

  it("says TODAY and YESTERDAY by the shop's local date, then the weekday and date", () => {
    expect(activityDayLabel(new Date("2026-12-29T00:05:00+01:00"), now)).toBe("TODAY");
    expect(activityDayLabel(new Date("2026-12-28T23:30:00Z"), now)).toBe("TODAY");
    expect(activityDayLabel(new Date("2026-12-28T22:59:00Z"), now)).toBe("YESTERDAY");
    expect(activityDayLabel(new Date("2026-12-27T12:00:00+01:00"), now)).toBe("SUN 27 DEC");
    expect(activityDayLabel(new Date("2025-12-27T12:00:00+01:00"), now)).toBe("SAT 27 DEC 2025");
  });

  it("keeps newest-first order and starts a new group only when the day changes", () => {
    const items = ["2026-12-29T12:00:00Z", "2026-12-29T08:00:00Z", "2026-12-28T15:00:00Z", "2026-12-27T15:00:00Z"];
    const groups = groupByDay(items, (iso) => new Date(iso), now);
    expect(groups.map((g) => [g.label, g.items.length])).toEqual([
      ["TODAY", 2],
      ["YESTERDAY", 1],
      ["SUN 27 DEC", 1],
    ]);
  });
});

describe("recent activity descriptions", () => {
  it("says what was sold, how it was paid and who sold it", () => {
    const shown = describeDashboardActivity(
      row({ activity_type: "sale", first_item_name: "viva omo 180g", first_item_quantity: 2, item_count: 3, payment_method: "credit", cashier_name: "Ada", total_amount: 1000 }),
      fmt,
    );
    expect(shown).toEqual({ title: "Sale: VIVA OMO 180G ×2 and 2 more", detail: "On credit · Ada", amount: "N1,000", tone: "in" });
  });

  it("shows a refund as money out with a minus sign, and nothing else gets one", () => {
    const refund = describeDashboardActivity(
      row({ activity_type: "return", first_item_name: "naked oil", first_item_quantity: 1, item_count: 1, sale_payment_method: "cash", cashier_name: "Chidi", total_refunded: 500 }),
      fmt,
    );
    expect(refund).toEqual({ title: "Return: NAKED OIL ×1", detail: "Cash refund · Chidi", amount: "−N500", tone: "out" });

    const sale = describeDashboardActivity(row({ activity_type: "sale", total_amount: 500 }), fmt);
    const po = describeDashboardActivity(row({ activity_type: "purchase_order", status: "received", total_amount: 500 }), fmt);
    expect(sale.amount).toBe("N500");
    expect(po.amount).toBe("N500");
    expect([sale.tone, po.tone]).not.toContain("out");
  });

  it("greys a purchase order that is not received yet and names the supplier", () => {
    for (const status of ["pending", "sent", "partially_received"]) {
      const shown = describeDashboardActivity(
        row({ activity_type: "purchase_order", status, supplier_name: "Emzor Ltd", ordered_by_name: "Pikalocal", total_amount: 24000 }),
        fmt,
      );
      expect(shown.tone).toBe("pending");
      expect(shown.title).toBe("Purchase order to Emzor Ltd");
    }
    const received = describeDashboardActivity(row({ activity_type: "purchase_order", status: "received", total_amount: 24000 }), fmt);
    expect(received.tone).toBe("plain");
  });

  it("puts a new product's price in the second line and nothing on the right", () => {
    const shown = describeDashboardActivity(row({ activity_type: "product", name: "amatem forte", selling_price: 2000 }), fmt);
    expect(shown).toEqual({ title: "New product: AMATEM FORTE", detail: "Sells for N2,000", amount: null, tone: "plain" });
  });

  it("never falls back to a raw id, transaction number or PO number when names are missing", () => {
    const bare: DashboardActivity["activity_type"][] = ["sale", "return", "purchase_order", "product", "expense", "stock_movement", "prescription"];
    for (const type of bare) {
      const { title, detail } = describeDashboardActivity(row({ activity_type: type }), fmt);
      const text = `${title} ${detail}`;
      expect(text).not.toMatch(/0f9a8b7c|TXN-|PO-AAAA|DRX-/);
      expect(title.length).toBeGreaterThan(0);
    }
  });
});

describe("DashboardActivityCard on the local database", () => {
  let db: Database;
  let DashboardActivityCard: typeof import("@/components/dashboard/dashboard-activity-card").DashboardActivityCard;

  beforeAll(async () => {
    const { createFinanceReportsDb } = await import("./helpers/finance-reports-db");
    db = await createFinanceReportsDb();
    ({ DashboardActivityCard } = await import("@/components/dashboard/dashboard-activity-card"));
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-29T15:00:00+01:00"));
    db.run(`DELETE FROM sales; DELETE FROM sale_items; DELETE FROM returns; DELETE FROM return_items; DELETE FROM users;
      DELETE FROM products; DELETE FROM purchase_orders; DELETE FROM suppliers; DELETE FROM expenses; DELETE FROM prescriptions; DELETE FROM stock_movements;`);
    db.run(`INSERT INTO users (id, first_name, last_name) VALUES ('u-owner', 'Pika', 'Local'), ('u-ada', 'Ada', '')`);
    db.run(`INSERT INTO products (id, name, selling_price, created_at) VALUES ('p1', 'viva omo 180g', 500, '2026-12-27T09:00:00.000Z')`);
    db.run(`INSERT INTO sales (id, transaction_number, user_id, subtotal, total_amount, payment_method, created_at, transaction_date, _deleted) VALUES
      ('s-ada', 'TXN-1', 'u-ada', 1000, 1000, 'cash', '2026-12-29T13:48:00.000Z', '2026-12-29T13:48:00.000Z', 0),
      ('s-own', 'TXN-2', 'u-owner', 700, 700, 'card', '2026-12-29T12:00:00.000Z', '2026-12-29T12:00:00.000Z', 0)`);
    db.run(`INSERT INTO sale_items (id, sale_id, product_id, product_name, quantity, unit_price, total_price) VALUES
      ('si1', 's-ada', 'p1', 'viva omo 180g', 2, 500, 1000), ('si2', 's-own', 'p1', NULL, 1, 700, 700)`);
    db.run(`INSERT INTO returns (id, sale_id, user_id, total_refunded, created_at, _deleted) VALUES ('r1', 's-own', 'u-owner', 700, '2026-12-29T12:20:00.000Z', 0)`);
    db.run(`INSERT INTO return_items (id, return_id, sale_item_id, product_id, quantity, unit_price, subtotal) VALUES ('ri1', 'r1', 'si2', 'p1', 1, 700, 700)`);
    db.run(`INSERT INTO suppliers (id, name) VALUES ('sup1', 'Emzor Ltd')`);
    db.run(`INSERT INTO purchase_orders (id, order_number, supplier_id, ordered_by, status, total_amount, created_at, _deleted) VALUES
      ('po1', 'PO-1', 'sup1', 'u-owner', 'pending', 24000, '2026-12-28T15:01:00.000Z', 0)`);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  const renderCard = () =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
        <DashboardActivityCard />
      </QueryClientProvider>,
    );

  it("groups the store's activity by day with names, a red refund, a grey unreceived order and no product amount", async () => {
    renderCard();
    const today = await screen.findByRole("group", { name: "TODAY" });
    expect(within(today).getByText("Sale: Viva Omo 180g ×2")).toBeTruthy();
    expect(within(today).getByText("Cash · Ada")).toBeTruthy();
    expect(within(today).getByText("Return: Viva Omo 180g ×1")).toBeTruthy();
    expect(within(today).getByText("Card refund · Pika Local")).toBeTruthy();
    expect(within(today).getByText(/^−/).getAttribute("data-tone")).toBe("out");

    const yesterday = screen.getByRole("group", { name: "YESTERDAY" });
    expect(within(yesterday).getByText("Purchase order to Emzor Ltd")).toBeTruthy();
    expect(within(yesterday).getByText(/24,000/).getAttribute("data-tone")).toBe("pending");

    const older = screen.getByRole("group", { name: "SUN 27 DEC" });
    expect(within(older).getByText("New product: Viva Omo 180g")).toBeTruthy();
    expect(within(older).getByText(/Sells for/)).toBeTruthy();
    expect(older.querySelector("[data-tone]")).toBeNull();
    expect(document.body.textContent).not.toMatch(/TXN-|PO-1\b|s-ada|po1/);
  });

  it("sends View all to the Activity Log, where the same feed is listed in full", async () => {
    renderCard();
    await screen.findByRole("group", { name: "TODAY" });
    expect(screen.getByRole("link", { name: "View all" }).getAttribute("href")).toBe("/activity-log");
  });

  it("shows a sales staff member only their own rows and no store-wide product additions", async () => {
    auth.current = { user: { id: "u-ada", role: "sales_staff" }, permissionGroup: { userId: "u-ada", permissions: ["process_sales"] } };
    renderCard();
    expect(await screen.findByText("Sale: Viva Omo 180g ×2")).toBeTruthy();
    expect(screen.queryByText(/Return:/)).toBeNull();
    expect(screen.queryByText(/Purchase order/)).toBeNull();
    expect(screen.queryByText(/New product/)).toBeNull();
    auth.current = { user: { id: "u-owner", role: "store_owner" }, permissionGroup: null };
  });
});

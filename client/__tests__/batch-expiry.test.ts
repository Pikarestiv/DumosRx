import { describe, it, expect, afterEach, vi } from "vitest";
import initSqlJs from "sql.js";
import { daysUntilExpiry, isBatchExpired, isBatchSellable, localDay, sellableThroughSql } from "@/lib/utils/batch-expiry";

const ORIGINAL_TZ = process.env.TZ;
const ZONES = ["Africa/Lagos", "America/New_York", "Pacific/Auckland"];
const EXPIRY = "2026-12-30";

const atLocal = (zone: string, day: number, h: number, m: number, s = 0) => {
  process.env.TZ = zone;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, day, h, m, s));
};

const sqlSellable = async (expiry: string | null) => {
  const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
  const db = new SQL.Database();
  db.run("CREATE TABLE b (expiry_date TEXT)");
  db.run("INSERT INTO b VALUES (?)", [expiry]);
  const rows = db.exec(`SELECT COUNT(*) FROM b WHERE ${sellableThroughSql("expiry_date")}`);
  db.close();
  return Number(rows[0].values[0][0]) === 1;
};

describe("shared batch expiry rule: sellable through the stored date, expired from the next local day", () => {
  afterEach(() => {
    vi.useRealTimers();
    process.env.TZ = ORIGINAL_TZ;
  });

  for (const zone of ZONES) {
    for (const [h, m] of [[0, 30], [12, 0], [23, 30]]) {
      it(`${zone} ${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")} on the expiry day: sellable, expires today`, async () => {
        atLocal(zone, 30, h, m);
        expect(localDay()).toBe(EXPIRY);
        expect(isBatchSellable(EXPIRY)).toBe(true);
        expect(isBatchExpired(EXPIRY)).toBe(false);
        expect(daysUntilExpiry(EXPIRY)).toBe(0);
        expect(await sqlSellable(EXPIRY)).toBe(true);
      });
    }

    it(`${zone} 00:00:01 the next local day: expired and not sellable`, async () => {
      atLocal(zone, 31, 0, 0, 1);
      expect(isBatchSellable(EXPIRY)).toBe(false);
      expect(isBatchExpired(EXPIRY)).toBe(true);
      expect(daysUntilExpiry(EXPIRY)).toBe(-1);
      expect(await sqlSellable(EXPIRY)).toBe(false);
    });

    it(`${zone} 23:59:59 the day before: one day left`, async () => {
      atLocal(zone, 29, 23, 59, 59);
      expect(daysUntilExpiry(EXPIRY)).toBe(1);
      expect(isBatchSellable(EXPIRY)).toBe(true);
    });
  }

  it("treats a missing expiry as sellable and never expired", async () => {
    atLocal("Africa/Lagos", 30, 12, 0);
    for (const value of [null, undefined, "", "  "]) {
      expect(isBatchSellable(value)).toBe(true);
      expect(isBatchExpired(value)).toBe(false);
      expect(daysUntilExpiry(value)).toBeNull();
    }
    expect(await sqlSellable(null)).toBe(true);
    expect(await sqlSellable("")).toBe(true);
  });

  it("reads only the calendar date of a stored timestamp", async () => {
    atLocal("America/New_York", 30, 23, 30);
    expect(isBatchSellable("2026-12-30T00:00:00.000000Z")).toBe(true);
    expect(await sqlSellable("2026-12-30T00:00:00.000000Z")).toBe(true);
    expect(isBatchExpired("2026-12-29 23:59:59")).toBe(true);
    expect(await sqlSellable("2026-12-29 23:59:59")).toBe(false);
  });

  it("takes an explicit today", () => {
    expect(isBatchSellable(EXPIRY, "2026-12-30")).toBe(true);
    expect(isBatchSellable(EXPIRY, "2026-12-31")).toBe(false);
    expect(daysUntilExpiry("2027-01-02", "2026-12-30")).toBe(3);
  });
});

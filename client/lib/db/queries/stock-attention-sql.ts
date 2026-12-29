import { addDays, format } from "date-fns";
import { DEFAULT_EXPIRY_WARNING_DAYS } from "@/lib/utils/expiry-warning-days";

const localDayLiteral = (offsetDays = 0) => `'${format(addDays(new Date(), offsetDays), "yyyy-MM-dd")}'`;

const LIVE_BATCH_SQL = (a: string) => `(${a}.is_active = 1 OR ${a}.is_active IS NULL) AND ${a}.quantity > 0`;
const HAS_EXPIRY_SQL = (a: string) => `${a}.expiry_date IS NOT NULL AND ${a}.expiry_date != ''`;

export const expiredBatchSql = (a: string) =>
  `(${LIVE_BATCH_SQL(a)} AND ${HAS_EXPIRY_SQL(a)} AND date(${a}.expiry_date) < ${localDayLiteral()})`;

export const expiringBatchSql = (a: string, warningDays: number) => {
  const parsed = Number(warningDays);
  const days = Number.isFinite(parsed) ? Math.trunc(parsed) : DEFAULT_EXPIRY_WARNING_DAYS;
  return `(${LIVE_BATCH_SQL(a)} AND ${HAS_EXPIRY_SQL(a)} AND date(${a}.expiry_date) >= ${localDayLiteral()} AND date(${a}.expiry_date) <= ${localDayLiteral(days)})`;
};

export const missingExpiryBatchSql = (a: string) =>
  `(${LIVE_BATCH_SQL(a)} AND (${a}.expiry_date IS NULL OR ${a}.expiry_date = ''))`;

export const dispensableQuantitySql = (a: string) =>
  `CASE WHEN (${a}.is_active = 1 OR ${a}.is_active IS NULL) AND (${a}.expiry_date IS NULL OR ${a}.expiry_date = '' OR date(${a}.expiry_date) > date('now')) THEN ${a}.quantity ELSE 0 END`;

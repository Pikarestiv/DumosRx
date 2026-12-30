import { addDays, differenceInCalendarDays, format, parseISO } from "date-fns";

type Expiry = string | null | undefined;

export const localDay = (offsetDays = 0) => format(addDays(new Date(), offsetDays), "yyyy-MM-dd");

export const localDayLiteral = (offsetDays = 0) => `'${localDay(offsetDays)}'`;

export const sellableThroughSql = (column: string) =>
  `(${column} IS NULL OR ${column} = '' OR date(${column}) >= ${localDayLiteral()})`;

export const expiredSql = (column: string) =>
  `(${column} IS NOT NULL AND ${column} != '' AND date(${column}) < ${localDayLiteral()})`;

const expiryDay = (expiry: Expiry) => String(expiry ?? "").trim().slice(0, 10);

export const isBatchExpired = (expiry: Expiry, today = localDay()) => {
  const day = expiryDay(expiry);
  return day !== "" && day < today;
};

export const isBatchSellable = (expiry: Expiry, today = localDay()) => !isBatchExpired(expiry, today);

export const daysUntilExpiry = (expiry: Expiry, today = localDay()): number | null => {
  const day = expiryDay(expiry);
  return day === "" ? null : differenceInCalendarDays(parseISO(day), parseISO(today));
};

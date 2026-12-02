import { differenceInCalendarDays, parseISO } from "date-fns";

const MONTH_THRESHOLD_DAYS = 100;
const DAYS_PER_MONTH = 30.44;

export interface ExpiryCountdown {
  text: string;
  description: string;
  urgent: boolean;
}

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;

export function expiryCountdown(
  expiryDate: string,
  warningDays: number,
  now: Date = new Date(),
): ExpiryCountdown | null {
  const expiry = parseISO(expiryDate);
  if (Number.isNaN(expiry.getTime())) return null;

  const days = differenceInCalendarDays(expiry, now);
  if (days < 0) {
    const text = `expired ${plural(-days, "day")} ago`;
    return { text, description: `Expired ${plural(-days, "day")} ago`, urgent: true };
  }
  if (days === 0) return { text: "today", description: "Expires today", urgent: true };

  const away =
    days > MONTH_THRESHOLD_DAYS ? plural(Math.round(days / DAYS_PER_MONTH), "month") : plural(days, "day");
  const urgent = days <= warningDays;
  return {
    text: `in ${away}`,
    description: urgent
      ? `Expires in ${away}, within your ${warningDays}-day expiry alert`
      : `Expires in ${away}`,
    urgent,
  };
}

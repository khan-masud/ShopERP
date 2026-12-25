import { shopDateKey } from "@/lib/utils";

export type GroupBy = "day" | "month";
export type ReportRange = { from: string; to: string; groupBy: GroupBy };

/** Longer day-by-day reports are refused by the server. */
const MAX_DAILY_DAYS = 366 * 5;

export function shiftDate(date: string, days: number) {
  const shifted = new Date(`${date}T00:00:00Z`);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted.toISOString().slice(0, 10);
}

/** The last number of days in the shop's calendar, today included. */
export function lastDays(days: number, groupBy: GroupBy = "day"): ReportRange {
  const today = shopDateKey();
  return { from: shiftDate(today, 1 - days), to: today, groupBy };
}

export function yesterdayRange(): ReportRange {
  const yesterday = shiftDate(shopDateKey(), -1);
  return { from: yesterday, to: yesterday, groupBy: "day" };
}

export function isValidRange(from: string, to: string) {
  const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);
  return isDate(from) && isDate(to) && from <= to;
}

/** Long ranges are shown by month, because one row per day would be too much. */
export function fitGrouping(range: ReportRange): ReportRange {
  return range.from < shiftDate(range.to, 1 - MAX_DAILY_DAYS) ? { ...range, groupBy: "month" } : range;
}

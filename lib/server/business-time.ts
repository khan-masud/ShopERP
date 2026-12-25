import { ApiError } from "@/lib/server/errors";

/**
 * The database stores instants in UTC. A shop's "day" follows its own clock, so
 * these helpers turn shop calendar days into UTC bounds and back.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_REPORT_DAYS = 366 * 50;
export const MAX_DAILY_REPORT_DAYS = 366 * 5;

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string) {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(timeZone, formatter);
  }

  return formatter;
}

export function isValidTimeZone(timeZone: string) {
  try {
    formatterFor(timeZone);
    return true;
  } catch {
    return false;
  }
}

export function utcOffsetMinutes(instant: Date, timeZone: string) {
  const parts = Object.fromEntries(
    formatterFor(timeZone).formatToParts(instant).map((part) => [part.type, Number(part.value)]),
  );
  const local = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return Math.round((local - instant.getTime()) / 60_000);
}

export function isValidDateKey(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function addDays(dateKey: string, days: number) {
  return new Date(Date.parse(`${dateKey}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

export function businessDateKey(instant: Date, timeZone: string) {
  return new Date(instant.getTime() + utcOffsetMinutes(instant, timeZone) * 60_000)
    .toISOString()
    .slice(0, 10);
}

export function businessToday(timeZone: string) {
  return businessDateKey(new Date(), timeZone);
}

/** The UTC instant at which a shop calendar day starts. */
export function startOfBusinessDay(dateKey: string, timeZone: string) {
  const wallClock = Date.parse(`${dateKey}T00:00:00Z`);
  const guess = wallClock - utcOffsetMinutes(new Date(wallClock), timeZone) * 60_000;
  return new Date(wallClock - utcOffsetMinutes(new Date(guess), timeZone) * 60_000);
}

export type BusinessRange = {
  from: string;
  to: string;
  timeZone: string;
  /** Inclusive UTC start. */
  start: Date;
  /** Exclusive UTC end. */
  end: Date;
  /** UTC offsets in force during the range; more than one when the clock changes. */
  offsets: OffsetSegment[];
};

type OffsetSegment = { until: Date | null; minutes: number };

function findOffsets(start: Date, end: Date, timeZone: string): OffsetSegment[] {
  const segments: OffsetSegment[] = [];
  let minutes = utcOffsetMinutes(start, timeZone);

  for (let time = start.getTime(); time < end.getTime(); time += DAY_MS) {
    const next = utcOffsetMinutes(new Date(time + DAY_MS), timeZone);
    if (next === minutes) {
      continue;
    }

    // The clock changed during this day. Narrow it down to the minute.
    let before = time;
    let after = time + DAY_MS;
    while (after - before > 60_000) {
      const middle = before + Math.floor((after - before) / 2);
      if (utcOffsetMinutes(new Date(middle), timeZone) === minutes) {
        before = middle;
      } else {
        after = middle;
      }
    }

    segments.push({ until: new Date(Math.round(after / 60_000) * 60_000), minutes });
    minutes = next;
  }

  return [...segments, { until: null, minutes }];
}

export function businessRange(from: string, to: string, timeZone: string): BusinessRange {
  const start = startOfBusinessDay(from, timeZone);
  const end = startOfBusinessDay(addDays(to, 1), timeZone);
  return { from, to, timeZone, start, end, offsets: findOffsets(start, end, timeZone) };
}

export function parseBusinessRange(
  searchParams: URLSearchParams,
  timeZone: string,
  defaultDays = 30,
): BusinessRange {
  const to = searchParams.get("to")?.trim() || businessToday(timeZone);
  const from =
    searchParams.get("from")?.trim() ||
    (isValidDateKey(to) ? addDays(to, 1 - defaultDays) : to);

  if (!isValidDateKey(from) || !isValidDateKey(to)) {
    throw new ApiError(400, "Invalid date range. Use YYYY-MM-DD");
  }

  if (from > to) {
    throw new ApiError(400, "From date cannot be later than to date");
  }

  if (addDays(from, MAX_REPORT_DAYS) <= to) {
    throw new ApiError(400, "Date range is too long");
  }

  return businessRange(from, to, timeZone);
}

/**
 * SQL that turns a UTC column into the shop's local time for every instant in the
 * range. It uses numeric offsets because MySQL's named zones are often not installed.
 */
export function localTimeSql(column: string, range: BusinessRange) {
  const cases = range.offsets.flatMap(({ until, minutes }) =>
    until
      ? [`WHEN ${column} < '${until.toISOString().slice(0, 19).replace("T", " ")}' THEN ${minutes}`]
      : [],
  );
  const last = range.offsets[range.offsets.length - 1].minutes;
  const offset = cases.length ? `CASE ${cases.join(" ")} ELSE ${last} END` : String(last);

  return `DATE_ADD(${column}, INTERVAL ${offset} MINUTE)`;
}

export function dayKeys(range: BusinessRange) {
  const keys: string[] = [];
  for (let key = range.from; key <= range.to; key = addDays(key, 1)) {
    keys.push(key);
  }

  return keys;
}

export function monthKeys(range: BusinessRange) {
  return [...new Set(dayKeys(range).map((key) => key.slice(0, 7)))];
}

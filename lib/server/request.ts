import type { NextRequest } from "next/server";
import type { z } from "zod";
import { isValidDateKey, startOfBusinessDay, addDays } from "@/lib/server/business-time";
import { ApiError } from "@/lib/server/errors";

export async function readJson<T extends z.ZodType>(
  request: NextRequest,
  schema: T,
): Promise<z.output<T>> {
  const body = await request.json().catch(() => {
    throw new ApiError(400, "Invalid JSON body");
  });

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = issue?.path.join(".");
    throw new ApiError(422, [field, issue?.message ?? "Invalid request"].filter(Boolean).join(": "));
  }

  return parsed.data;
}

export function cleanText(value?: string | null) {
  return value?.trim() || null;
}

export function parsePositiveInt(value: string | null, fallback: number, max: number, min = 1) {
  const parsed = Number(value ?? fallback);
  return Number.isFinite(parsed) ? Math.min(Math.max(Math.floor(parsed), min), max) : fallback;
}

function parseNumberId(input: string, what: string) {
  const id = Number(input);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new ApiError(400, `Invalid ${what} id`);
  }

  return id;
}

export const parseSaleId = (input: string) => parseNumberId(input, "sale");
export const parsePurchaseId = (input: string) => parseNumberId(input, "purchase");
export const parseShiftId = (input: string) => parseNumberId(input, "shift");

/** A search text for LIKE, in which % and _ mean themselves. */
export const likePattern = (text: string) => `%${text.replace(/[\\%_]/g, "\\$&")}%`;

export function parseUuid(input: string, what: string) {
  if (!/^[0-9a-fA-F-]{36}$/.test(input)) {
    throw new ApiError(400, `Invalid ${what} id`);
  }

  return input;
}

export const isDuplicateEntry = (error: unknown) =>
  typeof error === "object" && error !== null && "code" in error && error.code === "ER_DUP_ENTRY";

/** Adds an optional shop-day filter on a UTC column. */
export function dayFilter(
  searchParams: URLSearchParams,
  column: string,
  timeZone: string,
): { conditions: string[]; values: Date[] } {
  const from = searchParams.get("from")?.trim() ?? "";
  const to = searchParams.get("to")?.trim() ?? "";

  for (const [name, value] of [["from", from], ["to", to]] as const) {
    if (value && !isValidDateKey(value)) {
      throw new ApiError(400, `Invalid ${name} date. Use YYYY-MM-DD`);
    }
  }

  if (from && to && from > to) {
    throw new ApiError(400, "From date cannot be later than to date");
  }

  return {
    conditions: [
      ...(from ? [`${column} >= ?`] : []),
      ...(to ? [`${column} < ?`] : []),
    ],
    values: [
      ...(from ? [startOfBusinessDay(from, timeZone)] : []),
      ...(to ? [startOfBusinessDay(addDays(to, 1), timeZone)] : []),
    ],
  };
}

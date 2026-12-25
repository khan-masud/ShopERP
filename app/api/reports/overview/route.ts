import type { NextRequest } from "next/server";
import { addDays, businessRange, businessToday } from "@/lib/server/business-time";
import { branchScope } from "@/lib/server/branches";
import { assertCanViewReports } from "@/lib/server/permissions";
import { groupMetrics, loadCustomerTotals, loadDailyMetrics } from "@/lib/server/reports/ledger";
import { parsePositiveInt } from "@/lib/server/request";
import { requireUserFromRequest } from "@/lib/server/require-user";
import { handleApiError, jsonOk } from "@/lib/server/response";
import { getShopTimeZone } from "@/lib/server/site-settings";

function firstDayOfMonth(dateKey: string, monthsBack: number) {
  const [year, month] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1 - monthsBack, 1)).toISOString().slice(0, 10);
}

export async function GET(request: NextRequest) {
  try {
    const user = await requireUserFromRequest(request);
    await assertCanViewReports(user);

    const { searchParams } = new URL(request.url);
    const dayWindow = parsePositiveInt(searchParams.get("days"), 30, 90, 7);
    const monthWindow = parsePositiveInt(searchParams.get("months"), 12, 24, 3);

    const timeZone = await getShopTimeZone();
    const today = businessToday(timeZone);
    const monthRange = businessRange(firstDayOfMonth(today, monthWindow - 1), today, timeZone);
    const dayRange = businessRange(addDays(today, 1 - dayWindow), today, timeZone);
    const wholeRange = dayRange.start < monthRange.start ? dayRange : monthRange;

    const [days, customers] = await Promise.all([
      loadDailyMetrics({ ...wholeRange, branchId: branchScope(user, searchParams) }),
      loadCustomerTotals(),
    ]);

    const dailyTrend = groupMetrics(days, dayRange, "day");
    const monthlyTrend = groupMetrics(days, monthRange, "month");

    return jsonOk({
      generated_at: new Date().toISOString(),
      outstanding_due: customers.outstandingDue,
      daily_summary: dailyTrend[dailyTrend.length - 1],
      monthly_summary: monthlyTrend[monthlyTrend.length - 1],
      daily_trend: dailyTrend,
      monthly_trend: monthlyTrend,
      meta: {
        day_window: dayWindow,
        month_window: monthWindow,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}

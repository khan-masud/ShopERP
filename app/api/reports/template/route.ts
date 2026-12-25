import type { RowDataPacket } from "mysql2/promise";
import type { NextRequest } from "next/server";
import { roundMoney } from "@/lib/money";
import { branchScope } from "@/lib/server/branches";
import { parseBusinessRange } from "@/lib/server/business-time";
import { dbQuery } from "@/lib/server/db";
import { ApiError } from "@/lib/server/errors";
import { assertPermission } from "@/lib/server/permissions";
import {
  assertGroupingFits,
  branchParams,
  inBranch,
  loadCustomerTotals,
  loadDailyMetrics,
  loadPaymentsByMethod,
  loadStockMovement,
  loadSupplierTotals,
  sumMetrics,
} from "@/lib/server/reports/ledger";
import { TEMPLATE_KEYS, templateBuilders, type TemplateKey } from "@/lib/server/reports/templates";
import { parsePositiveInt } from "@/lib/server/request";
import { requireUserFromRequest } from "@/lib/server/require-user";
import { handleApiError, jsonOk } from "@/lib/server/response";
import { getSiteSettingsProfile } from "@/lib/server/site-settings";

interface DueRow extends RowDataPacket {
  customers: number;
  amount: string;
}

export async function GET(request: NextRequest) {
  try {
    const user = await requireUserFromRequest(request);
    await assertPermission(user, "reports", "view");

    const { searchParams } = new URL(request.url);
    const template = (searchParams.get("template") ?? "").trim().toLowerCase() as TemplateKey;
    if (!TEMPLATE_KEYS.includes(template)) {
      throw new ApiError(400, `Invalid template. Use one of: ${TEMPLATE_KEYS.join(", ")}`);
    }

    const settings = await getSiteSettingsProfile();
    const range = {
      ...parseBusinessRange(searchParams, settings.timezone),
      branchId: branchScope(user, searchParams),
    };
    const groupBy = searchParams.get("groupBy")?.trim() === "month" ? "month" : "day";
    assertGroupingFits(range, groupBy);

    const days = await loadDailyMetrics(range);
    const [report, customers, stock, suppliers, dueRows, payments] = await Promise.all([
      templateBuilders[template]({
        range,
        groupBy,
        settings,
        days,
        page: parsePositiveInt(searchParams.get("page"), 1, 100000),
        pageSize: parsePositiveInt(searchParams.get("pageSize"), 20, 200, 5),
      }),
      loadCustomerTotals(),
      loadStockMovement(range),
      loadSupplierTotals(range),
      dbQuery<DueRow[]>(
        `SELECT COUNT(DISTINCT customer_id) AS customers, COALESCE(SUM(due), 0) AS amount
         FROM sales
         WHERE created_at >= ? AND created_at < ? AND ${inBranch("branch_id")} AND due > 0`,
        [range.start, range.end, ...branchParams(range)],
      ),
      loadPaymentsByMethod(range),
    ]);

    const totals = sumMetrics(days.values());

    return jsonOk({
      template,
      range: { from: range.from, to: range.to, group_by: groupBy },
      summary: {
        sale_count: totals.sale_count,
        sales_total: totals.sales_total,
        refund_total: totals.refund_total,
        due_total: totals.due_total,
        paid_total: roundMoney(totals.collected_total - totals.due_collected),
        due_collected: totals.due_collected,
        collected_total: totals.collected_total,
        expenses_total: totals.expense_total,
        purchase_total: totals.purchase_total,
        gross_profit: totals.gross_profit,
        net_profit: totals.net_profit,
        outstanding_due: customers.outstandingDue,
        supplier_purchases: suppliers.purchased,
        supplier_payments: suppliers.paid,
        supplier_due: suppliers.outstanding,
        today_due_amount: roundMoney(Number(dueRows[0]?.amount ?? 0)),
        today_due_customers: Number(dueRows[0]?.customers ?? 0),
        total_customers: customers.total,
        due_customers: customers.withDue,
        stock_in_units: stock.restocked,
        stock_out_units: stock.sold,
        stock_adjustment_units: stock.adjusted,
        payments_by_method: payments,
      },
      table: report.table,
      extra_tables: report.extraTables ?? [],
      pagination: report.pagination,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

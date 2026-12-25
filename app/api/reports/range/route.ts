import type { RowDataPacket } from "mysql2/promise";
import type { NextRequest } from "next/server";
import { roundMoney } from "@/lib/money";
import { branchScope } from "@/lib/server/branches";
import { parseBusinessRange } from "@/lib/server/business-time";
import { dbQuery } from "@/lib/server/db";
import { assertCanViewReports } from "@/lib/server/permissions";
import {
  assertGroupingFits,
  branchParams,
  groupMetrics,
  inBranch,
  loadCustomerTotals,
  loadDailyMetrics,
  loadPaymentsByMethod,
  loadStockMovement,
  loadSupplierTotals,
  sumMetrics,
} from "@/lib/server/reports/ledger";
import { parsePositiveInt } from "@/lib/server/request";
import { requireUserFromRequest } from "@/lib/server/require-user";
import { handleApiError, jsonOk } from "@/lib/server/response";
import { getSiteSettingsProfile } from "@/lib/server/site-settings";
import { formatDateTime } from "@/lib/utils";

interface StockSnapshotRow extends RowDataPacket {
  total_products: number;
  total_stock_units: string;
  low_stock_count: number;
  out_of_stock_count: number;
  stock_value_buy: string;
  stock_value_sell: string;
}

interface ExpenseBreakdownRow extends RowDataPacket {
  category: string;
  expense_count: number;
  total_amount: string;
}

interface DueCustomerRow extends RowDataPacket {
  id: string;
  name: string | null;
  phone: string;
  due: string;
}

interface StockChangeRow extends RowDataPacket {
  product_id: string;
  product_name: string;
  entry_count: number;
  restocked_units: string;
  sold_units: string;
  adjustment_units: string;
  net_change_units: string;
  last_changed_at: Date;
}

export async function GET(request: NextRequest) {
  try {
    const user = await requireUserFromRequest(request);
    await assertCanViewReports(user);

    const { searchParams } = new URL(request.url);
    const settings = await getSiteSettingsProfile();
    const range = {
      ...parseBusinessRange(searchParams, settings.timezone),
      branchId: branchScope(user, searchParams),
    };
    const groupBy = searchParams.get("groupBy")?.trim() === "month" ? "month" : "day";
    assertGroupingFits(range, groupBy);

    const pageParam = searchParams.get("trendPage")?.trim() || searchParams.get("page")?.trim() || null;
    const pageSizeParam =
      searchParams.get("trendPageSize")?.trim() || searchParams.get("pageSize")?.trim() || null;
    const bounds = [range.start, range.end, ...branchParams(range)];

    const [
      days,
      customers,
      stockMovement,
      suppliers,
      paymentsByMethod,
      stockSnapshotRows,
      expenseRows,
      dueCustomerRows,
      stockChangeRows,
    ] = await Promise.all([
      loadDailyMetrics(range),
      loadCustomerTotals(),
      loadStockMovement(range),
      loadSupplierTotals(range),
      loadPaymentsByMethod(range),
      dbQuery<StockSnapshotRow[]>(
        `SELECT
           COUNT(*) AS total_products,
           COALESCE(SUM(stock), 0) AS total_stock_units,
           COALESCE(SUM(stock > 0 AND stock <= min_stock), 0) AS low_stock_count,
           COALESCE(SUM(stock <= 0), 0) AS out_of_stock_count,
           COALESCE(SUM(stock * buy_price), 0) AS stock_value_buy,
           COALESCE(SUM(stock * sell_price), 0) AS stock_value_sell
         FROM (
           SELECT p.buy_price, p.sell_price, p.min_stock,
                  IF(? IS NULL, p.stock, COALESCE(bs.stock, 0)) AS stock
           FROM products p
           LEFT JOIN branch_stock bs ON bs.product_id = p.id AND bs.branch_id = ?
           WHERE p.is_active = 1
         ) branch_products`,
        branchParams(range),
      ),
      dbQuery<ExpenseBreakdownRow[]>(
        `SELECT category, COUNT(*) AS expense_count, SUM(amount) AS total_amount
         FROM expenses
         WHERE expense_date BETWEEN ? AND ? AND is_deleted = 0 AND ${inBranch("branch_id")}
         GROUP BY category
         ORDER BY total_amount DESC`,
        [range.from, range.to, ...branchParams(range)],
      ),
      dbQuery<DueCustomerRow[]>(
        `SELECT c.id, MAX(c.name) AS name, MAX(c.phone) AS phone, SUM(s.due) AS due
         FROM sales s
         INNER JOIN customers c ON c.id = s.customer_id
         WHERE s.created_at >= ? AND s.created_at < ? AND ${inBranch("s.branch_id")} AND s.due > 0
         GROUP BY c.id
         ORDER BY due DESC, MAX(s.created_at) DESC
         LIMIT 200`,
        bounds,
      ),
      dbQuery<StockChangeRow[]>(
        `SELECT
           product_id,
           MAX(product_name) AS product_name,
           COUNT(*) AS entry_count,
           SUM(IF(change_type = 'restock', quantity_change, 0)) AS restocked_units,
           -SUM(IF(change_type = 'sale', quantity_change, 0)) AS sold_units,
           SUM(IF(change_type = 'adjustment', quantity_change, 0)) AS adjustment_units,
           SUM(quantity_change) AS net_change_units,
           MAX(created_at) AS last_changed_at
         FROM stock_history
         WHERE created_at >= ? AND created_at < ? AND ${inBranch("branch_id")}
         GROUP BY product_id
         ORDER BY last_changed_at DESC, product_name ASC
         LIMIT 2000`,
        bounds,
      ),
    ]);

    const trend = groupMetrics(days, range, groupBy);
    const paged = Boolean(pageParam || pageSizeParam);
    const pageSize = paged ? parsePositiveInt(pageSizeParam, 30, 500, 5) : Math.max(trend.length, 1);
    const totalPages = Math.max(Math.ceil(trend.length / pageSize), 1);
    const page = Math.min(parsePositiveInt(pageParam, 1, 100000), totalPages);
    const pagedTrend = trend.slice((page - 1) * pageSize, page * pageSize);

    const totals = sumMetrics(days.values());
    const stock = stockSnapshotRows[0];

    return jsonOk({
      range: { from: range.from, to: range.to, group_by: groupBy },
      summary: {
        ...totals,
        sales_amount_collected: totals.collected_total,
        net_sales_amount: roundMoney(totals.collected_total - totals.expense_total),
        total_customers: customers.total,
        due_customers_count: customers.withDue,
        outstanding_due: customers.outstandingDue,
        supplier_purchases: suppliers.purchased,
        supplier_payments: suppliers.paid,
        supplier_due: suppliers.outstanding,
      },
      trend: pagedTrend,
      payments_by_method: paymentsByMethod,
      inventory: {
        snapshot: {
          total_products: Number(stock?.total_products ?? 0),
          total_stock_units: Number(stock?.total_stock_units ?? 0),
          low_stock_count: Number(stock?.low_stock_count ?? 0),
          out_of_stock_count: Number(stock?.out_of_stock_count ?? 0),
          stock_value_buy: roundMoney(Number(stock?.stock_value_buy ?? 0)),
          stock_value_sell: roundMoney(Number(stock?.stock_value_sell ?? 0)),
        },
        movement: {
          restocked_units: stockMovement.restocked,
          sold_units: stockMovement.sold,
          adjustment_net_units: stockMovement.adjusted,
        },
      },
      expense_breakdown: expenseRows.map((row) => ({
        category: row.category,
        expense_count: Number(row.expense_count),
        total_amount: roundMoney(Number(row.total_amount)),
      })),
      top_due_customers: dueCustomerRows.map((row) => ({
        id: row.id,
        name: row.name,
        phone: row.phone,
        due: roundMoney(Number(row.due)),
      })),
      stock_changes: stockChangeRows.map((row) => ({
        id: row.product_id,
        product_id: row.product_id,
        product_name: row.product_name,
        entry_count: Number(row.entry_count),
        restocked_units: Number(row.restocked_units),
        sold_units: Number(row.sold_units),
        adjustment_units: Number(row.adjustment_units),
        net_change_units: Number(row.net_change_units),
        last_changed_at: formatDateTime(row.last_changed_at, settings),
      })),
      meta: {
        points: pagedTrend.length,
        total_points: trend.length,
        page,
        page_size: pageSize,
        total_pages: totalPages,
        has_next: page < totalPages,
        has_prev: page > 1,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}

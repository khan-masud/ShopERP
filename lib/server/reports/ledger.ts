import type { RowDataPacket } from "mysql2/promise";
import { roundMoney } from "@/lib/money";
import {
  addDays,
  type BusinessRange,
  dayKeys,
  localTimeSql,
  MAX_DAILY_REPORT_DAYS,
  monthKeys,
} from "@/lib/server/business-time";
import { dbQuery } from "@/lib/server/db";
import { ApiError } from "@/lib/server/errors";

/**
 * One source of truth for the money in every report.
 *
 * - A sale counts on the day it was made and a refund on the day it was given, so
 *   closed days never change afterwards.
 * - Gross profit is what the shop keeps after discounts and without VAT, minus the
 *   buying price of the goods.
 * - "Purchase" expenses pay for stock. That cost is already in gross profit when the
 *   goods are sold, so net profit does not subtract it a second time.
 */

export type GroupBy = "day" | "month";
export const STOCK_EXPENSE_CATEGORY = "Purchase";

type Totals = {
  sale_count: number;
  sales_total: number;
  refund_total: number;
  net_revenue: number;
  due_total: number;
  due_collected: number;
  /** All money received minus money given back. */
  collected_total: number;
  expense_total: number;
  purchase_total: number;
  gross_profit: number;
  net_profit: number;
};

export type PeriodMetrics = Totals & { period: string };

const emptyTotals = (): Totals => ({
  sale_count: 0,
  sales_total: 0,
  refund_total: 0,
  net_revenue: 0,
  due_total: 0,
  due_collected: 0,
  collected_total: 0,
  expense_total: 0,
  purchase_total: 0,
  gross_profit: 0,
  net_profit: 0,
});

interface PeriodRow extends RowDataPacket {
  period: string;
  [column: string]: unknown;
}

/** A range of days in one branch, or in all of them when branchId is null. */
export type ReportScope = BusinessRange & { branchId: string | null };

/** For a query where a null value means every branch. It takes the branch id twice. */
export const inBranch = (column: string) => `(? IS NULL OR ${column} = ?)`;
export const branchParams = (scope: ReportScope) => [scope.branchId, scope.branchId];

/** Sold and returned goods in the range, one row per line. Its values are ledgerParams. */
export const LINE_LEDGER_SQL = `
  SELECT s.created_at AS happened_at, si.product_id, si.product_name,
         si.original_quantity AS quantity,
         si.net_total AS revenue,
         si.buy_price * si.original_quantity AS cost
  FROM sales s
  INNER JOIN sale_items si ON si.sale_id = s.id
  WHERE s.created_at >= ? AND s.created_at < ? AND ${inBranch("s.branch_id")}
  UNION ALL
  SELECT r.created_at, ri.product_id, ri.product_name,
         -ri.quantity,
         -ri.net_total,
         -ri.buy_price * ri.quantity
  FROM sale_refunds r
  INNER JOIN sales s ON s.id = r.sale_id
  INNER JOIN sale_refund_items ri ON ri.refund_id = r.id
  WHERE r.created_at >= ? AND r.created_at < ? AND ${inBranch("s.branch_id")}`;

export function ledgerParams(scope: ReportScope) {
  const once = [scope.start, scope.end, ...branchParams(scope)];
  return [...once, ...once];
}

function toNumber(value: unknown) {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function addTotals(target: Totals, source: Partial<Totals>) {
  for (const key of Object.keys(source) as Array<keyof Totals>) {
    if (key in target) {
      target[key] = roundMoney(target[key] + toNumber(source[key]));
    }
  }
}

/** Totals for each shop day that had any activity. */
export async function loadDailyMetrics(range: ReportScope): Promise<Map<string, Totals>> {
  const day = (column: string) => `DATE_FORMAT(${localTimeSql(column, range)}, '%Y-%m-%d')`;
  const bounds = [range.start, range.end, ...branchParams(range)];

  const results = await Promise.all([
    dbQuery<PeriodRow[]>(
      `SELECT ${day("created_at")} AS period,
              COUNT(*) AS sale_count, SUM(original_total) AS sales_total, SUM(due) AS due_total
       FROM sales
       WHERE created_at >= ? AND created_at < ? AND ${inBranch("branch_id")}
       GROUP BY period`,
      bounds,
    ),
    dbQuery<PeriodRow[]>(
      `SELECT ${day("r.created_at")} AS period,
              SUM(r.refund_amount) AS refund_total, -SUM(r.refund_amount) AS sales_total
       FROM sale_refunds r
       INNER JOIN sales s ON s.id = r.sale_id
       WHERE r.created_at >= ? AND r.created_at < ? AND ${inBranch("s.branch_id")}
       GROUP BY period`,
      bounds,
    ),
    dbQuery<PeriodRow[]>(
      `SELECT ${day("l.happened_at")} AS period,
              SUM(l.revenue) AS net_revenue,
              SUM(l.revenue - l.cost) AS gross_profit,
              SUM(l.revenue - l.cost) AS net_profit
       FROM (${LINE_LEDGER_SQL}) l
       GROUP BY period`,
      ledgerParams(range),
    ),
    dbQuery<PeriodRow[]>(
      `SELECT ${day("created_at")} AS period,
              SUM(amount) AS collected_total,
              SUM(IF(kind = 'due', amount, 0)) AS due_collected
       FROM payment_entries
       WHERE created_at >= ? AND created_at < ? AND ${inBranch("branch_id")}
       GROUP BY period`,
      bounds,
    ),
    dbQuery<PeriodRow[]>(
      `SELECT DATE_FORMAT(expense_date, '%Y-%m-%d') AS period,
              SUM(amount) AS expense_total,
              SUM(IF(category = ?, amount, 0)) AS purchase_total,
              -SUM(IF(category = ?, 0, amount)) AS net_profit
       FROM expenses
       WHERE expense_date BETWEEN ? AND ? AND is_deleted = 0 AND ${inBranch("branch_id")}
       GROUP BY period`,
      [STOCK_EXPENSE_CATEGORY, STOCK_EXPENSE_CATEGORY, range.from, range.to, ...branchParams(range)],
    ),
  ]);

  const days = new Map<string, Totals>();
  for (const { period, ...values } of results.flat()) {
    const totals = days.get(period) ?? emptyTotals();
    addTotals(totals, values as Partial<Totals>);
    days.set(period, totals);
  }

  return days;
}

/** One entry for every day or month in the range, including those without activity. */
export function groupMetrics(
  days: Map<string, Totals>,
  range: BusinessRange,
  groupBy: GroupBy,
): PeriodMetrics[] {
  const keys = groupBy === "day" ? dayKeys(range) : monthKeys(range);
  const groups = new Map(keys.map((key) => [key, emptyTotals()]));

  for (const [day, totals] of days) {
    const group = groups.get(groupBy === "day" ? day : day.slice(0, 7));
    if (group && day >= range.from && day <= range.to) {
      addTotals(group, totals);
    }
  }

  return [...groups].map(([period, totals]) => ({ period, ...totals }));
}

export function sumMetrics(metrics: Iterable<Totals>): Totals {
  const total = emptyTotals();
  for (const item of metrics) {
    addTotals(total, item);
  }

  return total;
}

export function marginPercent(profit: number, revenue: number) {
  return revenue > 0 ? roundMoney((profit / revenue) * 100) : 0;
}

interface MovementRow extends RowDataPacket {
  restocked_units: string;
  sold_units: string;
  adjustment_units: string;
}

interface CustomerTotalsRow extends RowDataPacket {
  total_customers: number;
  due_customers: number;
  outstanding_due: string;
}

export async function loadStockMovement(range: ReportScope) {
  const rows = await dbQuery<MovementRow[]>(
    `SELECT SUM(IF(change_type = 'restock', quantity_change, 0)) AS restocked_units,
            -SUM(IF(change_type = 'sale', quantity_change, 0)) AS sold_units,
            SUM(IF(change_type = 'adjustment', quantity_change, 0)) AS adjustment_units
     FROM stock_history
     WHERE created_at >= ? AND created_at < ? AND ${inBranch("branch_id")}`,
    [range.start, range.end, ...branchParams(range)],
  );

  return {
    restocked: toNumber(rows[0]?.restocked_units),
    sold: toNumber(rows[0]?.sold_units),
    adjusted: toNumber(rows[0]?.adjustment_units),
  };
}

/** Inactive customers are included, because their due is still owed. */
export async function loadCustomerTotals() {
  const rows = await dbQuery<CustomerTotalsRow[]>(
    `SELECT SUM(is_active = 1) AS total_customers,
            SUM(due > 0) AS due_customers,
            SUM(due) AS outstanding_due
     FROM customers`,
  );

  return {
    total: toNumber(rows[0]?.total_customers),
    withDue: toNumber(rows[0]?.due_customers),
    outstandingDue: roundMoney(toNumber(rows[0]?.outstanding_due)),
  };
}

interface MethodRow extends RowDataPacket {
  method: string;
  sale_amount: string;
  due_amount: string;
  refund_amount: string;
  net_amount: string;
}

export async function loadPaymentsByMethod(range: ReportScope) {
  const rows = await dbQuery<MethodRow[]>(
    `SELECT method,
            SUM(IF(kind = 'sale', amount, 0)) AS sale_amount,
            SUM(IF(kind = 'due', amount, 0)) AS due_amount,
            -SUM(IF(kind = 'refund', amount, 0)) AS refund_amount,
            SUM(amount) AS net_amount
     FROM payment_entries
     WHERE created_at >= ? AND created_at < ? AND ${inBranch("branch_id")}
     GROUP BY method
     ORDER BY net_amount DESC`,
    [range.start, range.end, ...branchParams(range)],
  );

  return rows.map((row) => ({
    method: row.method,
    sale_amount: toNumber(row.sale_amount),
    due_amount: toNumber(row.due_amount),
    refund_amount: toNumber(row.refund_amount),
    net_amount: toNumber(row.net_amount),
  }));
}

interface SupplierTotalsRow extends RowDataPacket {
  purchased: string;
  paid: string;
  outstanding: string;
}

/** Goods from suppliers. Their cost reaches the profit when they are sold, not here. */
export async function loadSupplierTotals(range: ReportScope) {
  const bounds = [range.start, range.end, ...branchParams(range)];
  const rows = await dbQuery<SupplierTotalsRow[]>(
    `SELECT
       (SELECT COALESCE(SUM(IF(kind = 'receive', total, -total)), 0) FROM purchase_receipts
        WHERE created_at >= ? AND created_at < ? AND ${inBranch("branch_id")}) AS purchased,
       (SELECT COALESCE(SUM(amount), 0) FROM supplier_payments
        WHERE created_at >= ? AND created_at < ? AND ${inBranch("branch_id")}) AS paid,
       (SELECT COALESCE(SUM(GREATEST(due, 0)), 0) FROM suppliers) AS outstanding`,
    [...bounds, ...bounds],
  );

  return {
    purchased: toNumber(rows[0]?.purchased),
    paid: toNumber(rows[0]?.paid),
    outstanding: toNumber(rows[0]?.outstanding),
  };
}

export function assertGroupingFits(range: BusinessRange, groupBy: GroupBy) {
  if (groupBy === "day" && addDays(range.from, MAX_DAILY_REPORT_DAYS) <= range.to) {
    throw new ApiError(400, "Group by month for a range longer than 5 years");
  }
}

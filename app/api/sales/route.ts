import type { RowDataPacket } from "mysql2/promise";
import type { NextRequest } from "next/server";
import { branchFilter, branchScope } from "@/lib/server/branches";
import { dbQuery } from "@/lib/server/db";
import { ApiError } from "@/lib/server/errors";
import { assertPermission } from "@/lib/server/permissions";
import { dayFilter, parsePositiveInt } from "@/lib/server/request";
import { requireUserFromRequest } from "@/lib/server/require-user";
import { handleApiError, jsonOk } from "@/lib/server/response";
import { getShopTimeZone } from "@/lib/server/site-settings";

type QueryParam = string | number | boolean | Date | null;

interface SaleListRow extends RowDataPacket {
  id: number;
  customer_id: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  subtotal: string;
  discount_percent: string;
  discount_amount: string;
  total: string;
  paid: string;
  due: string;
  note: string | null;
  created_at: Date;
  created_by_name: string | null;
  branch_name: string;
  client_ref: string | null;
  is_offline: number;
  item_count: number;
  total_quantity: number;
  refund_count: number;
  refunded_quantity: string;
}

interface SalesSummaryRow extends RowDataPacket {
  sale_count: number;
  gross_total: string;
  total_paid: string;
  total_due: string;
}

interface SalesKpiRow extends RowDataPacket {
  total_sells_30d: number;
  pending_dues_count: number;
  total_customers: number;
  new_customers_30d: number;
}

type RefundFilter = "all" | "refundable" | "refunded";

function toNumber(value: unknown) {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

export async function GET(request: NextRequest) {
  try {
    const user = await requireUserFromRequest(request);
    await assertPermission(user, "sales", "view");

    const { searchParams } = new URL(request.url);
    const query = searchParams.get("q")?.trim() ?? "";
    const dates = dayFilter(searchParams, "s.created_at", await getShopTimeZone());
    const dueOnly = searchParams.get("dueOnly") === "1";
    const refundFilter = parseRefundFilter(searchParams.get("refundFilter"));
    const page = parsePositiveInt(searchParams.get("page"), 1, 1000000);
    const pageSize = parsePositiveInt(
      searchParams.get("pageSize") ?? searchParams.get("limit"),
      25,
      200,
    );
    const offset = (page - 1) * pageSize;

    const branchId = branchScope(user, searchParams);
    const inScope = branchFilter(branchId, "branch_id");
    const conditions: string[] = [];
    const values: QueryParam[] = [];

    if (branchId !== null) {
      conditions.push("s.branch_id = ?");
      values.push(branchId);
    }

    if (query) {
      const parsedId = Number(query);
      const hasSaleId = Number.isInteger(parsedId) && parsedId > 0;

      if (hasSaleId) {
        conditions.push("(s.id = ? OR s.customer_phone LIKE ? OR s.customer_name LIKE ?)");
        values.push(parsedId, `%${query}%`, `%${query}%`);
      } else {
        conditions.push("(s.customer_phone LIKE ? OR s.customer_name LIKE ? OR s.client_ref = ?)");
        values.push(`%${query}%`, `%${query}%`, query);
      }
    }

    conditions.push(...dates.conditions);
    values.push(...dates.values);

    if (dueOnly) {
      conditions.push("s.due > 0");
    }

    if (refundFilter === "refundable") {
      conditions.push("si.total_quantity > 0");
    }

    if (refundFilter === "refunded") {
      conditions.push("COALESCE(rs.refunded_quantity, 0) > 0");
    }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

    const listJoins = `
      LEFT JOIN users u ON u.id = s.created_by
      LEFT JOIN branches b ON b.id = s.branch_id
      LEFT JOIN (
        SELECT
          sale_id,
          COALESCE(SUM(CASE WHEN quantity > 0 THEN 1 ELSE 0 END), 0) AS item_count,
          COALESCE(SUM(quantity), 0) AS total_quantity
        FROM sale_items
        GROUP BY sale_id
      ) si ON si.sale_id = s.id
      LEFT JOIN (
        SELECT
          sale_id,
          COUNT(DISTINCT refund_id) AS refund_count,
          COALESCE(SUM(quantity), 0) AS refunded_quantity
        FROM sale_refund_items
        GROUP BY sale_id
      ) rs ON rs.sale_id = s.id`;

    const summaryJoins = `
      LEFT JOIN (
        SELECT
          sale_id,
          COALESCE(SUM(CASE WHEN quantity > 0 THEN 1 ELSE 0 END), 0) AS item_count,
          COALESCE(SUM(quantity), 0) AS total_quantity
        FROM sale_items
        GROUP BY sale_id
      ) si ON si.sale_id = s.id
      LEFT JOIN (
        SELECT
          sale_id,
          COUNT(DISTINCT refund_id) AS refund_count,
          COALESCE(SUM(quantity), 0) AS refunded_quantity
        FROM sale_refund_items
        GROUP BY sale_id
      ) rs ON rs.sale_id = s.id`;

    const [sales, summaryRows, kpiRows] = await Promise.all([
      dbQuery<SaleListRow[]>(
        `SELECT
           s.id,
           s.customer_id,
           s.customer_name,
           s.customer_phone,
           s.subtotal,
           s.discount_percent,
           s.discount_amount,
           s.total,
           s.paid,
           s.due,
           s.note,
           s.created_at,
           u.name AS created_by_name,
           b.name AS branch_name,
           s.client_ref,
           s.is_offline,
           COALESCE(si.item_count, 0) AS item_count,
           COALESCE(si.total_quantity, 0) AS total_quantity,
           COALESCE(rs.refund_count, 0) AS refund_count,
           COALESCE(rs.refunded_quantity, 0) AS refunded_quantity
         FROM sales s
         ${listJoins}
         ${where}
         ORDER BY s.created_at DESC, s.id DESC
         LIMIT ?
         OFFSET ?`,
        [...values, pageSize, offset],
      ),
      dbQuery<SalesSummaryRow[]>(
        `SELECT
           COUNT(*) AS sale_count,
           COALESCE(SUM(s.total), 0) AS gross_total,
           COALESCE(SUM(s.paid), 0) AS total_paid,
           COALESCE(SUM(s.due), 0) AS total_due
         FROM sales s
         ${summaryJoins}
         ${where}`,
        values,
      ),
      dbQuery<SalesKpiRow[]>(
        `SELECT
           (SELECT COUNT(*) FROM sales WHERE created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)${inScope.sql}) AS total_sells_30d,
           (SELECT COUNT(*) FROM sales WHERE due > 0${inScope.sql}) AS pending_dues_count,
           (SELECT COUNT(*) FROM customers WHERE is_active = 1) AS total_customers,
           (SELECT COUNT(*) FROM customers WHERE is_active = 1 AND created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)) AS new_customers_30d`,
        [...inScope.values, ...inScope.values],
      ),
    ]);

    const summary = summaryRows[0] ?? {
      sale_count: 0,
      gross_total: "0.00",
      total_paid: "0.00",
      total_due: "0.00",
    };

    const kpi = kpiRows[0] ?? {
      total_sells_30d: 0,
      pending_dues_count: 0,
      total_customers: 0,
      new_customers_30d: 0,
    };

    const totalCount = Number(summary.sale_count ?? 0);
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

    return jsonOk({
      sales,
      summary,
      stats: {
        total_sells_30d: toNumber(kpi.total_sells_30d),
        pending_dues_count: toNumber(kpi.pending_dues_count),
        total_customers: toNumber(kpi.total_customers),
        new_customers_30d: toNumber(kpi.new_customers_30d),
      },
      pagination: {
        page,
        page_size: pageSize,
        total_count: totalCount,
        total_pages: totalPages,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}

function parseRefundFilter(value: string | null): RefundFilter {
  if (!value || value === "all") {
    return "all";
  }

  if (value === "refundable" || value === "refunded") {
    return value;
  }

  throw new ApiError(400, "Invalid refund filter. Use all, refundable, or refunded");
}

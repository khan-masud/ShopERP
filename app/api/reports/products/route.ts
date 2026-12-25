import type { RowDataPacket } from "mysql2/promise";
import type { NextRequest } from "next/server";
import { roundMoney } from "@/lib/money";
import { branchScope } from "@/lib/server/branches";
import { parseBusinessRange } from "@/lib/server/business-time";
import { dbQuery } from "@/lib/server/db";
import { assertCanViewReports } from "@/lib/server/permissions";
import { LINE_LEDGER_SQL, ledgerParams, marginPercent } from "@/lib/server/reports/ledger";
import { parsePositiveInt } from "@/lib/server/request";
import { requireUserFromRequest } from "@/lib/server/require-user";
import { handleApiError, jsonOk } from "@/lib/server/response";
import { getShopTimeZone } from "@/lib/server/site-settings";

interface ProductProfitRow extends RowDataPacket {
  product_id: string;
  product_name: string;
  total_quantity: string;
  sales_total: string;
  cost_total: string;
  gross_profit: string;
}

interface CountRow extends RowDataPacket {
  total_count: number;
}

export async function GET(request: NextRequest) {
  try {
    const user = await requireUserFromRequest(request);
    await assertCanViewReports(user);

    const { searchParams } = new URL(request.url);
    const range = {
      ...parseBusinessRange(searchParams, await getShopTimeZone()),
      branchId: branchScope(user, searchParams),
    };
    const sortBy = searchParams.get("sortBy")?.trim() === "margin" ? "margin" : "profit";
    const limit = parsePositiveInt(searchParams.get("limit"), 10, 100);

    const countRows = await dbQuery<CountRow[]>(
      `SELECT COUNT(DISTINCT l.product_id) AS total_count FROM (${LINE_LEDGER_SQL}) l`,
      ledgerParams(range),
    );

    const totalCount = Number(countRows[0]?.total_count ?? 0);
    const totalPages = Math.max(Math.ceil(totalCount / limit), 1);
    const page = Math.min(parsePositiveInt(searchParams.get("page"), 1, 100000), totalPages);
    const offset = (page - 1) * limit;

    const margin = "IF(sales_total > 0, gross_profit / sales_total, 0)";
    const rows = await dbQuery<ProductProfitRow[]>(
      `SELECT * FROM (
         SELECT l.product_id,
                COALESCE(MAX(p.name), MAX(l.product_name)) AS product_name,
                SUM(l.quantity) AS total_quantity,
                SUM(l.revenue) AS sales_total,
                SUM(l.cost) AS cost_total,
                SUM(l.revenue - l.cost) AS gross_profit
         FROM (${LINE_LEDGER_SQL}) l
         LEFT JOIN products p ON p.id = l.product_id
         GROUP BY l.product_id
       ) totals
       ORDER BY ${sortBy === "margin" ? `${margin} DESC, gross_profit DESC` : `gross_profit DESC, ${margin} DESC`}, product_id
       LIMIT ? OFFSET ?`,
      [...ledgerParams(range), limit, offset],
    );

    const products = rows.map((row, index) => ({
      rank: offset + index + 1,
      product_id: row.product_id,
      product_name: row.product_name,
      total_quantity: Number(row.total_quantity),
      sales_total: roundMoney(Number(row.sales_total)),
      cost_total: roundMoney(Number(row.cost_total)),
      gross_profit: roundMoney(Number(row.gross_profit)),
      margin_percent: marginPercent(Number(row.gross_profit), Number(row.sales_total)),
    }));

    return jsonOk({
      range: { from: range.from, to: range.to },
      sort_by: sortBy,
      products,
      meta: {
        count: products.length,
        limit,
        page,
        total_count: totalCount,
        total_pages: totalPages,
        has_next: page < totalPages,
        has_prev: page > 1,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}

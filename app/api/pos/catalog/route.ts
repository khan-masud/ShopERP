import type { NextRequest } from "next/server";
import { dbQuery } from "@/lib/server/db";
import { assertPermission } from "@/lib/server/permissions";
import { BRANCH_STOCK_JOIN, type ProductRow } from "@/lib/server/products";
import { requireUserFromRequest } from "@/lib/server/require-user";
import { handleApiError, jsonOk } from "@/lib/server/response";

const MAX_PRODUCTS = 50_000;

/** Everything a till needs to keep selling when the connection is lost. */
export async function GET(request: NextRequest) {
  try {
    const user = await requireUserFromRequest(request);
    await assertPermission(user, "sales", "add");

    const products = await dbQuery<ProductRow[]>(
      `SELECT p.id, p.name, p.category, p.sku, p.unit, p.allow_fraction, p.sell_price,
              COALESCE(bs.stock, 0) AS stock, p.min_stock
       FROM products p
       ${BRANCH_STOCK_JOIN}
       WHERE p.is_active = 1
       ORDER BY p.name
       LIMIT ${MAX_PRODUCTS}`,
      [user.branch_id],
    );

    return jsonOk({ products, user_id: user.id, branch_id: user.branch_id });
  } catch (error) {
    return handleApiError(error);
  }
}

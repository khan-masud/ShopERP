import type { NextRequest } from "next/server";
import { logAudit } from "@/lib/server/audit";
import { withTransaction } from "@/lib/server/db";
import { ApiError } from "@/lib/server/errors";
import { assertPermission } from "@/lib/server/permissions";
import { productFieldsSchema, type ProductRow, withoutCost } from "@/lib/server/products";
import { readJson } from "@/lib/server/request";
import { requireUserFromRequest } from "@/lib/server/require-user";
import { handleApiError, jsonError, jsonOk } from "@/lib/server/response";

function parseProductId(value: string) {
  const productId = decodeURIComponent(value).trim();

  if (!/^[0-9a-fA-F-]{36}$/.test(productId)) {
    throw new ApiError(400, "Invalid product id");
  }

  return productId;
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ productId: string }> },
) {
  try {
    const user = await requireUserFromRequest(request);
    await assertPermission(user, "products", "edit");

    const resolvedParams = await params;
    const productId = parseProductId(resolvedParams.productId);

    const payload = await readJson(request, productFieldsSchema);

    const updatedProduct = await withTransaction(async (conn) => {
      const [rows] = await conn.query<ProductRow[]>(
        `SELECT
           id,
           name,
           category,
           sku,
           unit,
           buy_price,
           sell_price,
           stock,
           min_stock,
           supplier,
           expiry_date,
           is_active,
           created_at,
           updated_at
         FROM products
         WHERE id = ?
         LIMIT 1
         FOR UPDATE`,
        [productId],
      );

      const existing = rows[0];
      if (!existing) {
        throw new ApiError(404, "Product not found");
      }

      const targetSku = payload.sku?.trim().toUpperCase() || existing.sku;

      await conn.execute(
        `UPDATE products
         SET
           name = ?,
           category = ?,
           sku = ?,
           unit = ?,
           buy_price = ?,
           sell_price = ?,
           min_stock = ?,
           supplier = ?,
           expiry_date = ?,
           updated_at = NOW()
         WHERE id = ?`,
        [
          payload.name.trim(),
          payload.category,
          targetSku,
          payload.unit.trim(),
          payload.buy_price,
          payload.sell_price,
          payload.min_stock,
          payload.supplier?.trim() || null,
          payload.expiry_date || null,
          productId,
        ],
      );

      const [updatedRows] = await conn.query<ProductRow[]>(
        `SELECT
           id,
           name,
           category,
           sku,
           unit,
           buy_price,
           sell_price,
           stock,
           min_stock,
           supplier,
           expiry_date,
           is_active,
           created_at,
           updated_at
         FROM products
         WHERE id = ?
         LIMIT 1`,
        [productId],
      );

      await logAudit(
        {
          action: "Product Updated",
          tableName: "products",
          recordId: productId,
          detail: `Product ${existing.name} (${existing.sku}) updated to ${payload.name} (${targetSku}); buy ${existing.buy_price} -> ${payload.buy_price}, sell ${existing.sell_price} -> ${payload.sell_price}`,
          userId: user.id,
          userEmail: user.email,
        },
        request,
        conn,
      );

      return updatedRows[0] ?? existing;
    });

    return jsonOk({ product: updatedProduct });
  } catch (error) {
    if (typeof error === "object" && error && "code" in error && error.code === "ER_DUP_ENTRY") {
      return jsonError("SKU already exists", 409);
    }

    return handleApiError(error);
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ productId: string }> },
) {
  try {
    const user = await requireUserFromRequest(request);
    await assertPermission(user, "products", "delete");

    const resolvedParams = await params;
    const productId = parseProductId(resolvedParams.productId);

    const deletedProduct = await withTransaction(async (conn) => {
      const [rows] = await conn.query<ProductRow[]>(
        `SELECT
           id,
           name,
           category,
           sku,
           unit,
           buy_price,
           sell_price,
           stock,
           min_stock,
           supplier,
           expiry_date,
           is_active,
           created_at,
           updated_at
         FROM products
         WHERE id = ? AND is_active = 1
         LIMIT 1
         FOR UPDATE`,
        [productId],
      );

      const existing = rows[0];
      if (!existing) {
        throw new ApiError(404, "Product not found");
      }

      await conn.execute(
        `UPDATE products
         SET is_active = 0, updated_at = NOW()
         WHERE id = ?`,
        [productId],
      );

      await logAudit(
        {
          action: "Product Deleted",
          tableName: "products",
          recordId: productId,
          detail: `Product ${existing.name} (${existing.sku}) marked inactive`,
          userId: user.id,
          userEmail: user.email,
        },
        request,
        conn,
      );

      return existing;
    });

    return jsonOk({ product: withoutCost(deletedProduct) });
  } catch (error) {
    return handleApiError(error);
  }
}

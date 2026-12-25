import { randomBytes, randomUUID } from "crypto";
import type { RowDataPacket } from "mysql2/promise";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { DEFAULT_PRODUCT_CATEGORIES } from "@/lib/product-categories";
import { isMeasuredUnit } from "@/lib/quantity";
import { logAudit } from "@/lib/server/audit";
import { addDays, businessToday } from "@/lib/server/business-time";
import { dbQuery, withTransaction } from "@/lib/server/db";
import { assertPermission, canViewCost } from "@/lib/server/permissions";
import {
  BRANCH_STOCK_JOIN,
  PRODUCT_COLUMNS,
  productFieldsSchema,
  type ProductRow,
  quantitySchema,
  withoutCost,
} from "@/lib/server/products";
import { parsePositiveInt, readJson } from "@/lib/server/request";
import { requireUserFromRequest } from "@/lib/server/require-user";
import { assertQuantityFits, changeStock, lockProducts, requireActiveProduct } from "@/lib/server/stock";
import { handleApiError, jsonError, jsonOk } from "@/lib/server/response";
import { getShopTimeZone, getSiteSettingsProfile } from "@/lib/server/site-settings";

const createProductSchema = productFieldsSchema.extend({
  unit: z.string().trim().max(30).default("pcs"),
  stock: quantitySchema.default(0),
  min_stock: quantitySchema.optional(),
});

interface CategoryRow extends RowDataPacket {
  category: string;
}

interface ProductSummaryRow extends RowDataPacket {
  total_count: number;
  low_stock_count: number;
  stock_out_count: number;
  expiring_soon_count: number;
  total_product_value: string;
}

type QueryParam = string | number | boolean | Date | null;
type ProductSort = "updated" | "top_selling";
type ProductStockStatus = "all" | "low_stock" | "out_of_stock";
type ProductExpiryStatus = "all" | "expiring_30d";

function parseProductSort(value: string | null): ProductSort {
  if (value === "top_selling") {
    return "top_selling";
  }

  return "updated";
}

function parseProductStockStatus(value: string | null): ProductStockStatus {
  if (value === "low_stock") {
    return "low_stock";
  }

  if (value === "out_of_stock") {
    return "out_of_stock";
  }

  return "all";
}

function parseProductExpiryStatus(value: string | null): ProductExpiryStatus {
  if (value === "expiring_30d") {
    return "expiring_30d";
  }

  return "all";
}

function generateSku(name: string) {
  const base = name
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6)
    .padEnd(3, "X");
  const suffix = randomBytes(4).toString("hex").toUpperCase();
  return `${base}-${suffix}`;
}

export async function GET(request: NextRequest) {
  try {
    const user = await requireUserFromRequest(request);
    await assertPermission(user, "products", "view");

    const { searchParams } = new URL(request.url);
    const query = searchParams.get("q")?.trim();
    const category = searchParams.get("category")?.trim();
    const includeInactive = searchParams.get("includeInactive") === "1";
    const inStockOnly = searchParams.get("inStockOnly") === "1";
    const stockStatus = parseProductStockStatus(searchParams.get("stockStatus"));
    const expiryStatus = parseProductExpiryStatus(searchParams.get("expiryStatus"));
    const sort = parseProductSort(searchParams.get("sort"));
    const page = parsePositiveInt(searchParams.get("page"), 1, 1000000);
    const pageSize = parsePositiveInt(
      searchParams.get("pageSize") ?? searchParams.get("limit"),
      25,
      200,
    );
    const offset = (page - 1) * pageSize;
    const today = businessToday(await getShopTimeZone());
    const expiryWindow = [today, addDays(today, 30)];

    const conditions: string[] = [];
    const values: QueryParam[] = [];

    const ids = searchParams.get("ids")?.split(",").filter(Boolean).slice(0, 200);
    if (ids) {
      conditions.push(ids.length ? `p.id IN (${ids.map(() => "?").join(", ")})` : "1 = 0");
      values.push(...ids);
    }

    if (!includeInactive) {
      conditions.push("p.is_active = 1");
    }

    if (inStockOnly) {
      conditions.push("bs.stock > 0");
    }

    if (stockStatus === "low_stock") {
      conditions.push("bs.stock > 0 AND bs.stock <= p.min_stock");
    } else if (stockStatus === "out_of_stock") {
      conditions.push("COALESCE(bs.stock, 0) <= 0");
    }

    if (expiryStatus === "expiring_30d") {
      conditions.push(
        "p.expiry_date BETWEEN ? AND ?",
      );
      values.push(...expiryWindow);
    }

    if (query) {
      conditions.push("(p.name LIKE ? OR p.sku LIKE ?)");
      const pattern = `%${query.replace(/[\\%_]/g, "\\$&")}%`;
      values.push(pattern, pattern);
    }

    if (category) {
      conditions.push("p.category = ?");
      values.push(category);
    }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const listJoin =
      sort === "top_selling"
        ? `
         LEFT JOIN (
           SELECT
             si.product_id,
             COALESCE(SUM(si.quantity), 0) AS sold_quantity
           FROM sale_items si
           GROUP BY si.product_id
         ) ps ON ps.product_id = p.id`
        : "";

    const orderBy =
      sort === "top_selling"
        ? "ORDER BY COALESCE(ps.sold_quantity, 0) DESC, p.updated_at DESC"
        : "ORDER BY p.updated_at DESC";

    const [products, summaryRows, categoryRows, showCost] = await Promise.all([
      dbQuery<ProductRow[]>(
        `SELECT ${PRODUCT_COLUMNS}
         FROM products p
         ${BRANCH_STOCK_JOIN}
         ${listJoin}
         ${where}
         ${orderBy}
         LIMIT ?
         OFFSET ?`,
        [user.branch_id, ...values, pageSize, offset],
      ),
      dbQuery<ProductSummaryRow[]>(
        `SELECT
           COUNT(*) AS total_count,
           COALESCE(SUM(CASE WHEN bs.stock > 0 AND bs.stock <= p.min_stock THEN 1 ELSE 0 END), 0) AS low_stock_count,
           COALESCE(SUM(CASE WHEN COALESCE(bs.stock, 0) <= 0 THEN 1 ELSE 0 END), 0) AS stock_out_count,
           COALESCE(SUM(CASE WHEN p.expiry_date BETWEEN ? AND ? THEN 1 ELSE 0 END), 0) AS expiring_soon_count,
           COALESCE(SUM(bs.stock * p.buy_price), 0) AS total_product_value
         FROM products p
         ${BRANCH_STOCK_JOIN}
         ${where}`,
        [...expiryWindow, user.branch_id, ...values],
      ),
      dbQuery<CategoryRow[]>(
        `SELECT DISTINCT category FROM products WHERE is_active = 1 ORDER BY category LIMIT 500`,
      ),
      canViewCost(user),
    ]);

    const totalCount = Number(summaryRows[0]?.total_count ?? 0);
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

    return jsonOk({
      products: showCost ? products : products.map(withoutCost),
      categories: [
        ...new Set([...DEFAULT_PRODUCT_CATEGORIES, ...categoryRows.map((row) => row.category)]),
      ],
      pagination: {
        page,
        page_size: pageSize,
        total_count: totalCount,
        total_pages: totalPages,
      },
      summary: {
        low_stock_count: Number(summaryRows[0]?.low_stock_count ?? 0),
        stock_out_count: Number(summaryRows[0]?.stock_out_count ?? 0),
        expiring_soon_count: Number(summaryRows[0]?.expiring_soon_count ?? 0),
        total_product_value: showCost ? Number(summaryRows[0]?.total_product_value ?? 0) : null,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireUserFromRequest(request);
    await assertPermission(user, "products", "add");

    const payload = await readJson(request, createProductSchema);
    const sku = payload.sku?.toUpperCase() || generateSku(payload.name);
    const minStock = payload.min_stock ?? (await getSiteSettingsProfile()).low_stock_threshold;
    const productId = randomUUID();
    const unit = payload.unit || "pcs";
    const allowFraction = payload.allow_fraction ?? isMeasuredUnit(unit);
    assertQuantityFits({ name: payload.name, allow_fraction: Number(allowFraction) }, payload.stock);

    const product = await withTransaction(async (conn) => {
      await conn.execute(
        `INSERT INTO products (
          id, name, category, sku, unit, allow_fraction,
          buy_price, sell_price, stock, min_stock,
          supplier, expiry_date, is_active, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 1, NOW(), NOW())`,
        [
          productId,
          payload.name,
          payload.category,
          sku,
          unit,
          allowFraction,
          payload.buy_price,
          payload.sell_price,
          minStock,
          payload.supplier?.trim() || null,
          payload.expiry_date || null,
        ],
      );

      if (payload.stock > 0) {
        const locked = await lockProducts(conn, [productId], user.branch_id);
        await changeStock(conn, {
          product: requireActiveProduct(locked, productId),
          branchId: user.branch_id,
          type: "restock",
          change: payload.stock,
          note: "Opening stock",
          userId: user.id,
        });
      } else {
        await conn.execute(
          "INSERT INTO branch_stock (branch_id, product_id, stock) VALUES (?, ?, 0)",
          [user.branch_id, productId],
        );
      }

      await logAudit(
        {
          action: "Product Added",
          tableName: "products",
          recordId: productId,
          detail: `Product ${payload.name} (${sku}) created with stock ${payload.stock}`,
          userId: user.id,
          userEmail: user.email,
        },
        request,
        conn,
      );

      const [rows] = await conn.query<ProductRow[]>(
        `SELECT ${PRODUCT_COLUMNS} FROM products p ${BRANCH_STOCK_JOIN} WHERE p.id = ?`,
        [user.branch_id, productId],
      );

      return rows[0];
    });

    return jsonOk({ product }, 201);
  } catch (error) {
    if (typeof error === "object" && error && "code" in error && error.code === "ER_DUP_ENTRY") {
      return jsonError("SKU already exists", 409);
    }

    return handleApiError(error);
  }
}

import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { roundQuantity } from "@/lib/quantity";
import { ApiError } from "@/lib/server/errors";

export interface LockedProduct extends RowDataPacket {
  id: string;
  name: string;
  unit: string;
  allow_fraction: number;
  buy_price: string;
  sell_price: string;
  /** In the branch the products were locked for. */
  stock: number;
  /** In all branches together. */
  total_stock: number;
  min_stock: number;
  is_active: number;
}

interface BranchStockRow extends RowDataPacket {
  product_id: string;
  stock: number;
}

/**
 * Locks products for a stock change. Everything that changes stock comes through here
 * and locks in the order of the id, so two people changing the same goods wait for
 * each other instead of blocking each other.
 */
export async function lockProducts(conn: PoolConnection, productIds: string[], branchId: string) {
  const products = new Map<string, LockedProduct>();
  const ids = [...new Set(productIds)].sort();
  if (ids.length === 0) return products;

  const [rows] = await conn.query<LockedProduct[]>(
    `SELECT id, name, unit, allow_fraction, buy_price, sell_price, stock AS total_stock, min_stock, is_active
     FROM products
     WHERE id IN (?)
     ORDER BY id
     FOR UPDATE`,
    [ids],
  );
  const [stockRows] = await conn.query<BranchStockRow[]>(
    `SELECT product_id, stock FROM branch_stock
     WHERE branch_id = ? AND product_id IN (?)
     ORDER BY product_id
     FOR UPDATE`,
    [branchId, ids],
  );
  const stockByProduct = new Map(stockRows.map((row) => [row.product_id, row.stock]));

  for (const row of rows) {
    products.set(row.id, { ...row, stock: stockByProduct.get(row.id) ?? 0 } as LockedProduct);
  }

  return products;
}

export function requireActiveProduct(products: Map<string, LockedProduct>, productId: string) {
  const product = products.get(productId);
  if (!product || product.is_active !== 1) {
    throw new ApiError(404, "Product not found");
  }

  return product;
}

export function assertQuantityFits(
  product: Pick<LockedProduct, "name" | "allow_fraction">,
  quantity: number,
) {
  if (product.allow_fraction !== 1 && !Number.isInteger(quantity)) {
    throw new ApiError(422, `${product.name} is sold in whole units only`);
  }
}

type StockChange = {
  /** From lockProducts for the same branch. Its stock is kept up to date. */
  product: LockedProduct;
  branchId: string;
  type: "restock" | "sale" | "adjustment" | "transfer";
  change: number;
  note: string | null;
  userId: string;
  id?: string;
};

/** The only place that changes stock: the branch, the total and the history move together. */
export async function changeStock(conn: PoolConnection, change: StockChange) {
  const { product, branchId } = change;
  const before = product.stock;
  const after = roundQuantity(before + change.change);
  const totalAfter = roundQuantity(product.total_stock + change.change);

  await conn.execute(
    `INSERT INTO branch_stock (branch_id, product_id, stock) VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE stock = VALUES(stock)`,
    [branchId, product.id, after],
  );
  await conn.execute("UPDATE products SET stock = ?, updated_at = NOW() WHERE id = ?", [
    totalAfter,
    product.id,
  ]);
  await conn.execute(
    `INSERT INTO stock_history (
      id, branch_id, product_id, product_name, change_type,
      quantity_change, quantity_before, quantity_after, note, created_by, created_at
    ) VALUES (COALESCE(?, UUID()), ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
    [
      change.id ?? null,
      branchId,
      product.id,
      product.name,
      change.type,
      change.change,
      before,
      after,
      change.note?.slice(0, 255) ?? null,
      change.userId,
    ],
  );

  product.stock = after;
  product.total_stock = totalAfter;
  return { before, after };
}

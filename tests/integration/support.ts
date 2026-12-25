import { randomUUID } from "node:crypto";
import type { RowDataPacket } from "mysql2/promise";
import { connect } from "../../scripts/db-connection";
import { ApiSession } from "../support/api";

export const ADMIN = { email: "admin@example.com", password: "Integration1234" };
export const newSession = () => new ApiSession(process.env.TEST_BASE_URL!);
export const adminSession = () => newSession().login(ADMIN.email, ADMIN.password);

export type SaleLine = { product_id: string; quantity: number };

export async function query<T = Record<string, unknown>>(sql: string, params: string[] = []): Promise<T[]> {
  const connection = await connect();
  try {
    const [rows] = await connection.query<RowDataPacket[]>(sql, params);
    return rows as T[];
  } finally {
    await connection.end();
  }
}

export async function addProduct(admin: ApiSession, fields: Record<string, unknown> = {}) {
  const { product } = await admin.ok("POST", "/api/products", {
    name: "Test product",
    sku: `T-${randomUUID().slice(0, 8)}`,
    category: "Grocery",
    unit: "pcs",
    buy_price: 90,
    sell_price: 100,
    stock: 100,
    min_stock: 5,
    ...fields,
  });
  return product as { id: string; sku: string; stock: number };
}

export const stockOf = async (productId: string) =>
  Number((await query("SELECT stock FROM products WHERE id = ?", [productId]))[0].stock);

export const newPhone = () => `017${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

export async function setSettings(admin: ApiSession, changes: Record<string, unknown>) {
  const { settings } = await admin.ok("GET", "/api/settings");
  await admin.ok("PUT", "/api/settings", { ...settings, ...changes });
}

/** Rules that must hold for every sale whatever happened to it. Returns the broken ones. */
export async function brokenLedgerRules() {
  const rules: Record<string, string> = {
    "paid equals the money recorded": `SELECT s.id FROM sales s
       LEFT JOIN payment_entries p ON p.sale_id = s.id
       GROUP BY s.id, s.paid HAVING ABS(s.paid - COALESCE(SUM(p.amount), 0)) > 0.001`,
    "paid plus due equals total": "SELECT id FROM sales WHERE ABS(paid + due - total) > 0.001",
    "refunds explain the difference from the first total": `SELECT s.id FROM sales s
       LEFT JOIN (SELECT sale_id, SUM(refund_amount) AS amount FROM sale_refunds GROUP BY sale_id) r ON r.sale_id = s.id
       WHERE ABS(s.original_total - COALESCE(r.amount, 0) - s.total) > 0.001`,
    "the bill adds up": `SELECT id FROM sales
       WHERE ABS(subtotal - discount_amount + IF(vat_mode = 'exclusive', vat_amount, 0) + rounding_amount - total) > 0.001`,
    "customer due equals the due of their sales": `SELECT c.id FROM customers c
       LEFT JOIN sales s ON s.customer_id = c.id
       GROUP BY c.id, c.due HAVING ABS(c.due - COALESCE(SUM(s.due), 0)) > 0.001`,
    "no line is refunded beyond its net amount": `SELECT si.id FROM sale_items si
       INNER JOIN sale_refund_items r ON r.sale_item_id = si.id
       GROUP BY si.id, si.net_total HAVING SUM(r.net_total) - si.net_total > 0.001`,
  };

  const broken: string[] = [];
  for (const [name, sql] of Object.entries(rules)) {
    if ((await query(sql)).length > 0) broken.push(name);
  }
  return broken;
}

import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { ADMIN } from "./support";

type Row = Record<string, string | number | null>;

/**
 * A small shop as the first version stored it: no payment ledger, no original amounts.
 * Sale 1 was 900 after discount. The customer paid 500, later 200, then returned goods for 180.
 * Sale 2 was 100, paid in full and returned completely.
 */
export function legacyTables(): Record<string, Row[]> {
  const [userId, productId, customerId, firstItem, secondItem, firstRefund, secondRefund] = Array.from(
    { length: 7 },
    () => randomUUID(),
  );
  const at = (time: string) => `2025-01-${time}:00`;
  const item = { product_id: productId, product_name: "Miniket Rice", buy_price: 80, sell_price: 100 };

  return {
    site_settings: [{ id: 1, site_name: "Old shop", short_name: "Old" }],
    role_permissions: [{ role: "staff", module_key: "sales", can_view: 1, can_add: 1, can_edit: 0, can_delete: 0 }],
    users: [
      { id: userId, name: "Owner", email: ADMIN.email, password_hash: bcrypt.hashSync(ADMIN.password, 4), role: "admin", is_active: 1 },
    ],
    login_history: [],
    products: [
      { id: productId, name: item.product_name, category: "Food", sku: "OLD-1", buy_price: 80, sell_price: 100, stock: 50 },
    ],
    customers: [{ id: customerId, name: "Karim", phone: "01700000001", due: 20, loyalty_points: 14 }],
    sales: [
      { id: 1, customer_id: customerId, customer_phone: "01700000001", subtotal: 800, discount_percent: 10, total: 720, tendered: 500, paid: 700, due: 20, created_by: userId, created_at: at("10 12:00") },
      { id: 2, customer_id: customerId, customer_phone: "01700000001", subtotal: 0, discount_percent: 0, total: 0, tendered: 100, paid: 0, due: 0, created_by: userId, created_at: at("11 12:00") },
    ],
    sale_items: [
      { ...item, id: firstItem, sale_id: 1, quantity: 8, total: 800 },
      { ...item, id: secondItem, sale_id: 2, quantity: 0, total: 0 },
    ],
    stock_history: [],
    expenses: [],
    due_payments: [
      { id: randomUUID(), sale_id: 1, customer_id: customerId, amount: 200, created_by: userId, created_at: at("12 12:00") },
    ],
    sale_refunds: [
      { id: firstRefund, sale_id: 1, customer_id: customerId, gross_amount: 200, refund_amount: 180, created_by: userId, created_at: at("13 12:00") },
      { id: secondRefund, sale_id: 2, customer_id: customerId, gross_amount: 100, refund_amount: 100, created_by: userId, created_at: at("14 12:00") },
    ],
    sale_refund_items: [
      { ...item, id: randomUUID(), refund_id: firstRefund, sale_item_id: firstItem, sale_id: 1, quantity: 2, gross_total: 200, refund_total: 180 },
      { ...item, id: randomUUID(), refund_id: secondRefund, sale_item_id: secondItem, sale_id: 2, quantity: 1, gross_total: 100, refund_total: 100 },
    ],
    audit_logs: [],
  };
}

/** What the ledger has to say about that shop after an upgrade or a restore. */
export const EXPECTED_LEGACY_LEDGER = {
  totals: [900, 100],
  payments: ["1 due 200.00", "1 sale 500.00", "2 refund -100.00", "2 sale 100.00"],
};

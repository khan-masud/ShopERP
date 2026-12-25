import { randomUUID } from "crypto";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { z } from "zod";
import { roundMoney } from "@/lib/money";
import { roundQuantity } from "@/lib/quantity";
import { ApiError } from "@/lib/server/errors";
import { moneySchema, paymentMethodSchema, positiveMoneySchema } from "@/lib/server/payments";
import { positiveQuantitySchema } from "@/lib/server/products";
import { cleanText } from "@/lib/server/request";
import type { SessionUser } from "@/lib/server/require-user";
import { shiftForMoney } from "@/lib/server/shifts";
import { assertQuantityFits, changeStock, lockProducts } from "@/lib/server/stock";

/**
 * Buying from suppliers. Goods that come in raise the stock and what the shop owes.
 * Their cost reaches the profit when they are sold, so nothing here is an expense.
 */

export type PurchaseStatus = "ordered" | "partial" | "received" | "cancelled";

export interface SupplierRow extends RowDataPacket {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  note: string | null;
  opening_due: string;
  due: string;
  is_active: number;
}

export interface PurchaseRow extends RowDataPacket {
  id: number;
  supplier_id: string;
  supplier_name: string;
  branch_id: string;
  branch_name: string;
  status: PurchaseStatus;
}

export interface PurchaseItemRow extends RowDataPacket {
  id: string;
  product_id: string;
  product_name: string;
  quantity: number;
  received_quantity: number;
  returned_quantity: number;
  unit_cost: string;
}

export const supplierPaymentFields = {
  amount: positiveMoneySchema,
  method: paymentMethodSchema.default("cash"),
  reference: z.string().trim().max(100).optional().nullable(),
  /** The cash came out of the open shift's drawer, and not from somewhere else. */
  from_drawer: z.boolean().default(false),
};

export const receiveItemSchema = z.object({
  product_id: z.string().min(10).max(36),
  quantity: positiveQuantitySchema,
  /** What the supplier charged, when it is not the price that was ordered. */
  unit_cost: moneySchema.optional(),
});

export async function lockSupplier(conn: PoolConnection, supplierId: string) {
  const [rows] = await conn.query<SupplierRow[]>("SELECT * FROM suppliers WHERE id = ? FOR UPDATE", [
    supplierId,
  ]);
  if (!rows[0]) {
    throw new ApiError(404, "Supplier not found");
  }

  return rows[0];
}

export async function lockPurchase(conn: PoolConnection, purchaseId: number, user: SessionUser) {
  const [rows] = await conn.query<PurchaseRow[]>(
    `SELECT p.id, p.supplier_id, s.name AS supplier_name, p.branch_id, b.name AS branch_name, p.status
     FROM purchases p
     INNER JOIN suppliers s ON s.id = p.supplier_id
     INNER JOIN branches b ON b.id = p.branch_id
     WHERE p.id = ?
     FOR UPDATE OF p`,
    [purchaseId],
  );
  const purchase = rows[0];
  if (!purchase) {
    throw new ApiError(404, "Purchase not found");
  }

  if (purchase.branch_id !== user.branch_id) {
    throw new ApiError(409, `This purchase belongs to ${purchase.branch_name}. Work there to change it`);
  }

  const [items] = await conn.query<PurchaseItemRow[]>(
    "SELECT * FROM purchase_items WHERE purchase_id = ? ORDER BY line_no FOR UPDATE",
    [purchaseId],
  );
  return { purchase, items };
}

async function changeSupplierDue(conn: PoolConnection, supplierId: string, change: number) {
  await conn.execute("UPDATE suppliers SET due = due + ?, updated_at = NOW() WHERE id = ?", [
    change,
    supplierId,
  ]);
}

function statusOf(items: PurchaseItemRow[]): PurchaseStatus {
  if (items.every((item) => item.received_quantity >= item.quantity)) return "received";
  return items.some((item) => item.received_quantity > 0) ? "partial" : "ordered";
}

type Movement = {
  purchase: PurchaseRow;
  items: PurchaseItemRow[];
  requested: Array<{ product_id: string; quantity: number; unit_cost?: number }>;
  note?: string | null;
};

function matchItems({ items, requested }: Movement) {
  const byProduct = new Map(items.map((item) => [item.product_id, item]));
  const seen = new Set<string>();

  return requested.map((line) => {
    const item = byProduct.get(line.product_id);
    if (!item || seen.has(line.product_id)) {
      throw new ApiError(400, "One of the products is not in this purchase, or is there twice");
    }

    seen.add(line.product_id);
    return { item, quantity: line.quantity, unitCost: line.unit_cost };
  });
}

async function saveReceipt(
  conn: PoolConnection,
  user: SessionUser,
  movement: Movement,
  kind: "receive" | "return",
  lines: Array<{ item: PurchaseItemRow; quantity: number; unitCost: number; total: number }>,
) {
  const { purchase } = movement;
  const receiptId = randomUUID();
  const total = roundMoney(lines.reduce((sum, line) => sum + line.total, 0));

  await conn.execute(
    `INSERT INTO purchase_receipts (
      id, purchase_id, supplier_id, branch_id, kind, total, note, created_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
    [
      receiptId,
      purchase.id,
      purchase.supplier_id,
      purchase.branch_id,
      kind,
      total,
      cleanText(movement.note),
      user.id,
    ],
  );
  for (const line of lines) {
    await conn.execute(
      `INSERT INTO purchase_receipt_items (
        id, receipt_id, purchase_item_id, product_id, product_name, quantity, unit_cost, total
      ) VALUES (UUID(), ?, ?, ?, ?, ?, ?, ?)`,
      [
        receiptId,
        line.item.id,
        line.item.product_id,
        line.item.product_name,
        line.quantity,
        line.unitCost,
        line.total,
      ],
    );
  }

  await changeSupplierDue(conn, purchase.supplier_id, kind === "receive" ? total : -total);
  return { receiptId, total };
}

/** Puts goods into stock. The supplier row must be locked already. */
export async function receiveGoods(conn: PoolConnection, user: SessionUser, movement: Movement) {
  const { purchase, items } = movement;
  if (purchase.status === "cancelled") {
    throw new ApiError(409, "This purchase was cancelled");
  }
  if (purchase.status === "received") {
    throw new ApiError(409, "All goods of this purchase have come in. Add a new purchase for more");
  }

  const matched = matchItems(movement);
  const products = await lockProducts(
    conn,
    matched.map(({ item }) => item.product_id),
    purchase.branch_id,
  );
  const lines = [];

  for (const { item, quantity, unitCost: givenCost } of matched) {
    const product = products.get(item.product_id);
    if (!product) {
      throw new ApiError(404, "Product not found");
    }

    assertQuantityFits(product, quantity);
    const unitCost = givenCost ?? Number(item.unit_cost);

    // The buying price becomes the average of the goods on the shelf and the new ones,
    // so the profit of what is sold next is based on what the shop really paid.
    const inStock = Math.max(product.total_stock, 0);
    const averageCost = roundMoney(
      (inStock * Number(product.buy_price) + quantity * unitCost) / (inStock + quantity),
    );

    await changeStock(conn, {
      product,
      branchId: purchase.branch_id,
      type: "restock",
      change: quantity,
      note: `Purchase #${purchase.id} from ${purchase.supplier_name}`,
      userId: user.id,
    });
    await conn.execute(
      "UPDATE products SET buy_price = ?, supplier = COALESCE(supplier, ?) WHERE id = ?",
      [averageCost, purchase.supplier_name, item.product_id],
    );

    item.received_quantity = roundQuantity(item.received_quantity + quantity);
    await conn.execute("UPDATE purchase_items SET received_quantity = ? WHERE id = ?", [
      item.received_quantity,
      item.id,
    ]);
    lines.push({ item, quantity, unitCost, total: roundMoney(quantity * unitCost) });
  }

  const status = statusOf(items);
  await conn.execute("UPDATE purchases SET status = ? WHERE id = ?", [status, purchase.id]);
  return { ...(await saveReceipt(conn, user, movement, "receive", lines)), status };
}

interface ReceivedValueRow extends RowDataPacket {
  purchase_item_id: string;
  value: string;
}

/** Sends goods back to the supplier for what was paid for them. */
export async function returnGoods(conn: PoolConnection, user: SessionUser, movement: Movement) {
  const { purchase } = movement;
  const matched = matchItems(movement);
  const products = await lockProducts(
    conn,
    matched.map(({ item }) => item.product_id),
    purchase.branch_id,
  );
  const [valueRows] = await conn.query<ReceivedValueRow[]>(
    `SELECT i.purchase_item_id, SUM(IF(r.kind = 'receive', i.total, -i.total)) AS value
     FROM purchase_receipt_items i
     INNER JOIN purchase_receipts r ON r.id = i.receipt_id
     WHERE r.purchase_id = ?
     GROUP BY i.purchase_item_id`,
    [purchase.id],
  );
  const values = new Map(valueRows.map((row) => [row.purchase_item_id, Number(row.value)]));
  const lines = [];

  for (const { item, quantity } of matched) {
    const kept = roundQuantity(item.received_quantity - item.returned_quantity);
    if (quantity > kept) {
      throw new ApiError(400, `Only ${kept} of ${item.product_name} can go back`);
    }

    const product = products.get(item.product_id);
    if (!product) {
      throw new ApiError(404, "Product not found");
    }
    if (quantity < kept) {
      assertQuantityFits(product, quantity);
    }
    if (product.stock < quantity) {
      throw new ApiError(400, `Insufficient stock for ${product.name}: ${product.stock} left`);
    }

    // The last goods take the whole remaining value, so nothing is lost to rounding.
    const value = values.get(item.id) ?? 0;
    const total = quantity === kept ? roundMoney(value) : roundMoney((value * quantity) / kept);

    await changeStock(conn, {
      product,
      branchId: purchase.branch_id,
      type: "adjustment",
      change: -quantity,
      note: `Returned to ${purchase.supplier_name} from purchase #${purchase.id}`,
      userId: user.id,
    });
    await conn.execute(
      "UPDATE purchase_items SET returned_quantity = returned_quantity + ? WHERE id = ?",
      [quantity, item.id],
    );
    lines.push({ item, quantity, unitCost: roundMoney(total / quantity), total });
  }

  return saveReceipt(conn, user, movement, "return", lines);
}

type SupplierPayment = {
  supplier: SupplierRow;
  purchaseId: number | null;
  /** Negative when the supplier gives money back. */
  amount: number;
  method: string;
  reference?: string | null;
  note?: string | null;
  fromDrawer: boolean;
};

/** Records money given to a supplier. The supplier row must be locked already. */
export async function paySupplier(conn: PoolConnection, user: SessionUser, payment: SupplierPayment) {
  let shiftId: number | null = null;
  if (payment.fromDrawer) {
    if (payment.method !== "cash") {
      throw new ApiError(422, "Only cash can come from the drawer");
    }

    shiftId = await shiftForMoney(conn, user);
    if (shiftId === null) {
      throw new ApiError(409, "Open your shift before you pay from the drawer");
    }
  }

  const id = randomUUID();
  await conn.execute(
    `INSERT INTO supplier_payments (
      id, supplier_id, purchase_id, branch_id, shift_id, method, amount, reference, note, created_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
    [
      id,
      payment.supplier.id,
      payment.purchaseId,
      user.branch_id,
      shiftId,
      payment.method,
      payment.amount,
      cleanText(payment.reference),
      cleanText(payment.note),
      user.id,
    ],
  );
  await changeSupplierDue(conn, payment.supplier.id, -payment.amount);
  return id;
}

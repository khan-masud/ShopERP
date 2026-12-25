import type { PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { loyaltyPointsFor } from "@/lib/loyalty";
import { roundMoney } from "@/lib/money";
import { priceSale } from "@/lib/pricing";
import { logAudit } from "@/lib/server/audit";
import { withTransaction } from "@/lib/server/db";
import { ApiError } from "@/lib/server/errors";
import {
  beginIdempotentRequest,
  buildIdempotencyHash,
  completeIdempotentRequest,
  readIdempotencyKey,
} from "@/lib/server/idempotency";
import {
  MAX_MONEY,
  moneySchema,
  paymentPartSchema,
  recordPayment,
  settlePayment,
} from "@/lib/server/payments";
import { assertPermission } from "@/lib/server/permissions";
import { cleanText, readJson } from "@/lib/server/request";
import { requireUserFromRequest } from "@/lib/server/require-user";
import { handleApiError, jsonOk } from "@/lib/server/response";
import { getSiteSettingsProfile } from "@/lib/server/site-settings";

const VIP_SPEND_THRESHOLD = 10_000;

const checkoutSchema = z.object({
  /** Leave the phone out for a walk-in customer who pays in full. */
  customer_phone: z.string().trim().max(40).optional().nullable()
    .refine((phone) => !phone || phone.length >= 8, "Phone number must be at least 8 digits"),
  customer_name: z.string().max(191).optional().nullable(),
  customer_address: z.string().max(255).optional().nullable(),
  discount_percent: z.number().min(0).max(100).optional(),
  discount_amount: moneySchema.optional(),
  /** Cash handed over. Use payments for anything other than cash. */
  paid: moneySchema.optional(),
  payments: z.array(paymentPartSchema).max(10).optional(),
  /** The bill the cashier sees. The sale stops when a price has changed since. */
  expected_total: moneySchema.optional(),
  note: z.string().max(1500).optional().nullable(),
  items: z
    .array(
      z.object({
        product_id: z.string().min(10).max(36),
        quantity: z.number().int().positive().max(1_000_000),
      }),
    )
    .min(1)
    .max(500),
});

interface CustomerRow extends RowDataPacket {
  id: string;
  name: string | null;
  address: string | null;
}

interface ProductRow extends RowDataPacket {
  id: string;
  name: string;
  buy_price: string;
  sell_price: string;
  stock: number;
  is_active: number;
}

type CheckoutResponse = {
  sale_id: number;
  customer_id: string | null;
  customer_phone: string | null;
  subtotal: number;
  discount_percent: number;
  discount_amount: number;
  vat_percent: number;
  vat_mode: "inclusive" | "exclusive";
  vat_amount: number;
  rounding_amount: number;
  total: number;
  tendered: number;
  paid: number;
  due: number;
  change: number;
  loyalty_earned: number;
  /** True when the discounted price does not cover what the shop paid for the goods. */
  below_cost: boolean;
  payments: Array<{ method: string; amount: number }>;
  items: Array<{
    product_id: string;
    product_name: string;
    quantity: number;
    sell_price: number;
    total: number;
  }>;
};

async function findOrCreateCustomer(
  conn: PoolConnection,
  phone: string,
  name: string | null,
  address: string | null,
) {
  // One statement, so two tills adding the same new customer cannot collide.
  await conn.execute(
    `INSERT INTO customers (
      id, name, phone, address, type, due, loyalty_points, is_active, created_at, updated_at
    ) VALUES (UUID(), ?, ?, ?, 'Regular', 0, 0, 1, NOW(), NOW())
    ON DUPLICATE KEY UPDATE
      name = COALESCE(VALUES(name), name),
      address = COALESCE(VALUES(address), address),
      is_active = 1,
      updated_at = NOW()`,
    [name, phone, address],
  );

  const [rows] = await conn.query<CustomerRow[]>(
    `SELECT id, name, address FROM customers WHERE phone = ? LIMIT 1 FOR UPDATE`,
    [phone],
  );

  return rows[0];
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireUserFromRequest(request);
    await assertPermission(user, "sales", "add");

    const payload = await readJson(request, checkoutSchema);
    const idempotencyKey = readIdempotencyKey(request);
    const idempotencyHash = idempotencyKey ? buildIdempotencyHash(payload) : null;
    const settings = await getSiteSettingsProfile();

    // The same product can be sent on more than one line, for example after two scans.
    const quantities = new Map<string, number>();
    for (const item of payload.items) {
      quantities.set(item.product_id, (quantities.get(item.product_id) ?? 0) + item.quantity);
    }

    const result = await withTransaction<{ replayed: boolean; data: CheckoutResponse }>(
      async (conn) => {
        if (idempotencyKey && idempotencyHash) {
          const replay = await beginIdempotentRequest<CheckoutResponse>(conn, {
            userId: user.id,
            scope: "sales.checkout",
            key: idempotencyKey,
            requestHash: idempotencyHash,
          });

          if (replay.replayed) {
            return { replayed: true, data: replay.response };
          }
        }

        const customerPhone = cleanText(payload.customer_phone);
        const customer = customerPhone
          ? await findOrCreateCustomer(
              conn,
              customerPhone,
              cleanText(payload.customer_name),
              cleanText(payload.customer_address),
            )
          : null;
        const customerId = customer?.id ?? null;

        // Every checkout locks products in the same order, so two tills selling the
        // same goods wait for each other instead of blocking each other.
        const productIds = [...quantities.keys()].sort();
        const [productRows] = await conn.query<ProductRow[]>(
          `SELECT id, name, buy_price, sell_price, stock, is_active
           FROM products
           WHERE id IN (?)
           ORDER BY id
           FOR UPDATE`,
          [productIds],
        );
        const productById = new Map(productRows.map((row) => [row.id, row]));

        const lines = [...quantities].map(([productId, quantity]) => {
          const product = productById.get(productId);
          if (!product || product.is_active !== 1) {
            throw new ApiError(404, `Product ${productId} not found`);
          }

          if (product.stock < quantity) {
            throw new ApiError(
              400,
              `Insufficient stock for ${product.name}: ${product.stock} left, ${quantity} in the cart`,
            );
          }

          return {
            product,
            quantity,
            buyPrice: Number(product.buy_price),
            sellPrice: Number(product.sell_price),
          };
        });

        const price = priceSale({
          lines: lines.map((line) => ({ unitPrice: line.sellPrice, quantity: line.quantity })),
          discountPercent: payload.discount_percent,
          discountAmount: payload.discount_amount,
          vatPercent: settings.vat_percent,
          vatMode: settings.vat_mode,
          roundTotal: settings.is_pos_rounding_enabled,
        });

        if (price.total > MAX_MONEY || price.subtotal > MAX_MONEY) {
          throw new ApiError(422, "The bill is too large for one sale");
        }

        if (payload.expected_total !== undefined && payload.expected_total !== price.total) {
          throw new ApiError(
            409,
            `The bill changed to ${price.total.toFixed(2)} because a price or setting was updated. Check it and try again`,
          );
        }

        const discountLimit = settings.staff_max_discount_percent;
        if (
          user.role !== "admin" &&
          price.discountAmount > roundMoney((price.subtotal * discountLimit) / 100)
        ) {
          throw new ApiError(403, `Staff can give a discount of up to ${discountLimit}%. Ask an admin`);
        }

        const payment = settlePayment(
          payload.payments ??
            (payload.paid ? [{ method: "cash", amount: payload.paid, reference: null }] : []),
          price.total,
        );

        if (payment.due > 0 && !customerId) {
          throw new ApiError(422, "Add the customer's phone number to sell on due");
        }

        const [saleResult] = await conn.execute<ResultSetHeader>(
          `INSERT INTO sales (
            customer_id, customer_name, customer_phone, customer_address,
            subtotal, discount_percent, discount_amount,
            vat_mode, vat_percent, vat_amount, rounding_amount,
            total, original_total, tendered, paid, due, note,
            created_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
          [
            customerId,
            customer?.name ?? cleanText(payload.customer_name),
            customerPhone,
            customer?.address ?? cleanText(payload.customer_address),
            price.subtotal,
            price.discountPercent,
            price.discountAmount,
            settings.vat_mode,
            settings.vat_percent,
            price.vatAmount,
            price.roundingAmount,
            price.total,
            price.total,
            payment.tendered,
            payment.paid,
            payment.due,
            cleanText(payload.note),
            user.id,
          ],
        );

        const saleId = saleResult.insertId;

        for (const [index, line] of lines.entries()) {
          const stockAfter = line.product.stock - line.quantity;

          await conn.execute(
            `INSERT INTO sale_items (
              id, sale_id, product_id, product_name,
              quantity, original_quantity, buy_price, sell_price, total, net_total, created_at
            ) VALUES (UUID(), ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
            [
              saleId,
              line.product.id,
              line.product.name,
              line.quantity,
              line.quantity,
              line.buyPrice,
              line.sellPrice,
              roundMoney(line.sellPrice * line.quantity),
              price.lineNets[index],
            ],
          );

          await conn.execute(`UPDATE products SET stock = ?, updated_at = NOW() WHERE id = ?`, [
            stockAfter,
            line.product.id,
          ]);

          await conn.execute(
            `INSERT INTO stock_history (
              id, product_id, product_name, change_type,
              quantity_change, quantity_before, quantity_after,
              note, created_by, created_at
            ) VALUES (UUID(), ?, ?, 'sale', ?, ?, ?, ?, ?, NOW())`,
            [
              line.product.id,
              line.product.name,
              -line.quantity,
              line.product.stock,
              stockAfter,
              `Sale #${saleId}`,
              user.id,
            ],
          );
        }

        for (const part of payment.kept) {
          await recordPayment(conn, {
            kind: "sale",
            sourceId: String(saleId),
            saleId,
            customerId,
            method: part.method,
            amount: part.amount,
            reference: part.reference,
            userId: user.id,
          });
        }

        const loyaltyEarned = customerId ? loyaltyPointsFor(price.total) : 0;
        if (customerId) {
          await conn.execute(
            `UPDATE customers
             SET due = due + ?, loyalty_points = loyalty_points + ?, updated_at = NOW()
             WHERE id = ?`,
            [payment.due, loyaltyEarned, customerId],
          );

          // Only a regular customer moves up. Wholesale is a choice the shop made.
          await conn.execute(
            `UPDATE customers
             SET type = 'VIP'
             WHERE id = ? AND type = 'Regular'
               AND (SELECT COALESCE(SUM(total), 0) FROM sales WHERE customer_id = ?) > ?`,
            [customerId, customerId, VIP_SPEND_THRESHOLD],
          );
        }

        const cost = roundMoney(
          lines.reduce((sum, line) => sum + line.buyPrice * line.quantity, 0),
        );
        const belowCost = roundMoney(price.total - price.vatAmount) < cost;

        await logAudit(
          {
            action: "Sale Created",
            tableName: "sales",
            recordId: String(saleId),
            detail: `Sale #${saleId} created with total ${price.total.toFixed(2)}, discount ${price.discountAmount.toFixed(2)} and ${lines.length} items${belowCost ? " (below cost)" : ""}`,
            userId: user.id,
            userEmail: user.email,
          },
          request,
          conn,
        );

        const data: CheckoutResponse = {
          sale_id: saleId,
          customer_id: customerId,
          customer_phone: customerPhone,
          subtotal: price.subtotal,
          discount_percent: price.discountPercent,
          discount_amount: price.discountAmount,
          vat_percent: settings.vat_percent,
          vat_mode: settings.vat_mode,
          vat_amount: price.vatAmount,
          rounding_amount: price.roundingAmount,
          total: price.total,
          tendered: payment.tendered,
          paid: payment.paid,
          due: payment.due,
          change: payment.change,
          loyalty_earned: loyaltyEarned,
          below_cost: belowCost,
          payments: payment.kept.map(({ method, amount }) => ({ method, amount })),
          items: lines.map((line) => ({
            product_id: line.product.id,
            product_name: line.product.name,
            quantity: line.quantity,
            sell_price: line.sellPrice,
            total: roundMoney(line.sellPrice * line.quantity),
          })),
        };

        if (idempotencyKey && idempotencyHash) {
          await completeIdempotentRequest(conn, {
            userId: user.id,
            scope: "sales.checkout",
            key: idempotencyKey,
            requestHash: idempotencyHash,
            response: data,
          });
        }

        return { replayed: false, data };
      },
    );

    return jsonOk(result.data, result.replayed ? 200 : 201);
  } catch (error) {
    return handleApiError(error);
  }
}

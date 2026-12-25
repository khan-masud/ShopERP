import type { PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { loyaltyPointsFor } from "@/lib/loyalty";
import { roundMoney } from "@/lib/money";
import { priceSale } from "@/lib/pricing";
import { roundQuantity } from "@/lib/quantity";
import { logAudit } from "@/lib/server/audit";
import { requireActiveBranch } from "@/lib/server/branches";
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
import { positiveQuantitySchema } from "@/lib/server/products";
import { cleanText, isDuplicateEntry, readJson } from "@/lib/server/request";
import { requireUserFromRequest, type SessionUser } from "@/lib/server/require-user";
import { handleApiError, jsonOk } from "@/lib/server/response";
import { refreshClosedShift, shiftAt, shiftForMoney } from "@/lib/server/shifts";
import { getSiteSettingsProfile } from "@/lib/server/site-settings";
import { assertQuantityFits, changeStock, lockProducts } from "@/lib/server/stock";

const VIP_SPEND_THRESHOLD = 10_000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** How long a sale made without a connection can wait before it is sent. */
const OFFLINE_SALE_MAX_DAYS = 14;
/** A till without a connection can still show a price that was replaced this long ago. */
const OLD_PRICE_MAX_DAYS = 30;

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
        quantity: positiveQuantitySchema,
        /** The price the customer paid. Only used for a sale made offline. */
        unit_price: moneySchema.optional(),
      }),
    )
    .min(1)
    .max(500),
  /** The till's own number for this sale. The same number is never saved twice. */
  client_ref: z.string().trim().regex(/^[A-Za-z0-9-]{8,60}$/, "Invalid sale number").optional(),
  /**
   * For a sale that already happened while there was no connection. The goods and the
   * money have changed hands, so missing stock or a newer price does not stop it.
   */
  offline: z
    .object({
      sold_at: z.iso.datetime(),
      branch_id: z.string().min(10).max(36),
    })
    .optional(),
}).refine((sale) => !sale.offline || sale.client_ref, "An offline sale needs its own number");

interface CustomerRow extends RowDataPacket {
  id: string;
  name: string | null;
  address: string | null;
}

interface KnownSaleRow extends RowDataPacket {
  id: number;
  created_by: string;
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

type Offline = NonNullable<z.output<typeof checkoutSchema>["offline"]>;

function offlineSaleTime(offline: Offline) {
  const soldAt = new Date(offline.sold_at);
  const age = Date.now() - soldAt.getTime();

  if (age > OFFLINE_SALE_MAX_DAYS * DAY_MS) {
    throw new ApiError(422, `An offline sale has to be sent within ${OFFLINE_SALE_MAX_DAYS} days`);
  }

  // The clock of a till can run ahead. A sale is never in the future.
  return age < 0 ? new Date() : soldAt;
}

function assertOfflineBranch(offline: Offline, user: SessionUser) {
  if (user.role !== "admin" && offline.branch_id !== user.branch_id) {
    throw new ApiError(409, "This sale was made in another branch. Work there again to save it");
  }
}

/** The price on the till counts when it really was the price of this product lately. */
async function assertRecentPrice(conn: PoolConnection, productId: string, price: number, name: string) {
  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT 1 FROM product_prices
     WHERE product_id = ? AND sell_price = ? AND replaced_at >= ?
     LIMIT 1`,
    [productId, price, new Date(Date.now() - OLD_PRICE_MAX_DAYS * DAY_MS)],
  );
  if (rows.length === 0) {
    throw new ApiError(409, `${name} was never sold for ${price.toFixed(2)}. Check the price`);
  }
}

async function findSaleByRef(conn: PoolConnection, ref: string, user: SessionUser) {
  const [rows] = await conn.query<KnownSaleRow[]>(
    "SELECT id, created_by FROM sales WHERE client_ref = ? LIMIT 1",
    [ref],
  );
  if (rows[0] && rows[0].created_by !== user.id) {
    throw new ApiError(409, "This offline sale was already saved by someone else");
  }

  return rows[0]?.id ?? null;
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
    const tillPrices = new Map<string, number>();
    for (const item of payload.items) {
      quantities.set(
        item.product_id,
        roundQuantity((quantities.get(item.product_id) ?? 0) + item.quantity),
      );
      if (item.unit_price !== undefined) {
        tillPrices.set(item.product_id, item.unit_price);
      }
    }

    const { offline } = payload;
    if (offline) {
      assertOfflineBranch(offline, user);
    }
    const soldAt = offline ? offlineSaleTime(offline) : new Date();
    const branch = offline
      ? await requireActiveBranch(offline.branch_id)
      : { id: user.branch_id, name: user.branch_name };

    const result = await withTransaction<{ replayed: boolean; data: CheckoutResponse }>(
      async (conn) => {
        // The till may have tried this sale online first and never got the answer.
        const known = offline && payload.client_ref
          ? await findSaleByRef(conn, payload.client_ref, user)
          : null;
        if (known) {
          return { replayed: true, data: { sale_id: known } as CheckoutResponse };
        }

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

        const offlineShift = offline ? await shiftAt(conn, user, soldAt) : null;
        const shiftId = offline ? (offlineShift?.id ?? null) : await shiftForMoney(conn, user);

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

        const products = await lockProducts(conn, [...quantities.keys()], branch.id);

        const lines = [...quantities].map(([productId, quantity]) => {
          const product = products.get(productId);
          if (!product || (product.is_active !== 1 && !offline)) {
            throw new ApiError(404, `Product ${productId} not found`);
          }

          assertQuantityFits(product, quantity);
          if (product.stock < quantity && !offline) {
            throw new ApiError(
              400,
              `Insufficient stock for ${product.name}: ${product.stock} left, ${quantity} in the cart`,
            );
          }

          return {
            product,
            quantity,
            buyPrice: Number(product.buy_price),
            sellPrice: (offline && tillPrices.get(productId)) || Number(product.sell_price),
            isShort: product.stock < quantity,
          };
        });

        for (const line of lines) {
          if (line.sellPrice !== Number(line.product.sell_price)) {
            await assertRecentPrice(conn, line.product.id, line.sellPrice, line.product.name);
          }
        }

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
            branch_id, client_ref, is_offline, customer_id, customer_name, customer_phone, customer_address,
            subtotal, discount_percent, discount_amount,
            vat_mode, vat_percent, vat_amount, rounding_amount,
            total, original_total, tendered, paid, due, note,
            created_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            branch.id,
            payload.client_ref ?? null,
            offline ? 1 : 0,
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
            soldAt,
          ],
        );

        const saleId = saleResult.insertId;

        for (const [index, line] of lines.entries()) {
          await conn.execute(
            `INSERT INTO sale_items (
              id, sale_id, product_id, product_name,
              quantity, original_quantity, buy_price, sell_price, total, net_total, created_at
            ) VALUES (UUID(), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
              soldAt,
            ],
          );

          await changeStock(conn, {
            product: line.product,
            branchId: branch.id,
            type: "sale",
            change: -line.quantity,
            note: `Sale #${saleId}`,
            userId: user.id,
          });
        }

        for (const part of payment.kept) {
          await recordPayment(conn, {
            kind: "sale",
            sourceId: String(saleId),
            branchId: branch.id,
            shiftId,
            saleId,
            customerId,
            method: part.method,
            amount: part.amount,
            reference: part.reference,
            userId: user.id,
            at: soldAt,
          });
        }

        if (offlineShift?.isClosed) {
          await refreshClosedShift(conn, offlineShift.id);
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
        const shortNames = lines
          .filter((line) => line.isShort)
          .map((line) => line.product.name)
          .join(", ");
        const belowCost = roundMoney(price.total - price.vatAmount) < cost;

        await logAudit(
          {
            action: "Sale Created",
            tableName: "sales",
            recordId: String(saleId),
            detail: `Sale #${saleId} created with total ${price.total.toFixed(2)}, discount ${price.discountAmount.toFixed(2)} and ${lines.length} items${belowCost ? " (below cost)" : ""}${offline ? ` made offline at ${soldAt.toISOString()} as ${payload.client_ref}` : ""}${shortNames ? `; not enough stock for ${shortNames}` : ""}`,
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
    // Two tabs can send the same sale at once. The next try finds the saved one.
    return handleApiError(
      isDuplicateEntry(error) ? new ApiError(503, "This sale is being saved already. Try again") : error,
    );
  }
}

import { randomUUID } from "crypto";
import type { RowDataPacket } from "mysql2/promise";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { loyaltyPointsFor } from "@/lib/loyalty";
import { roundMoney } from "@/lib/money";
import { PAYMENT_METHODS } from "@/lib/payment-methods";
import { priceRefund, type VatMode } from "@/lib/pricing";
import { roundQuantity } from "@/lib/quantity";
import { logAudit } from "@/lib/server/audit";
import { withTransaction } from "@/lib/server/db";
import { ApiError } from "@/lib/server/errors";
import {
  beginIdempotentRequest,
  buildIdempotencyHash,
  completeIdempotentRequest,
  readIdempotencyKey,
} from "@/lib/server/idempotency";
import { recordPayment } from "@/lib/server/payments";
import { assertPermission } from "@/lib/server/permissions";
import { positiveQuantitySchema } from "@/lib/server/products";
import { cleanText, parseSaleId, readJson } from "@/lib/server/request";
import { requireUserFromRequest } from "@/lib/server/require-user";
import { handleApiError, jsonOk } from "@/lib/server/response";
import { shiftForMoney } from "@/lib/server/shifts";
import { assertQuantityFits, changeStock, lockProducts } from "@/lib/server/stock";

const refundSchema = z.object({
  items: z
    .array(
      z.object({
        sale_item_id: z.string().min(10).max(36),
        quantity: positiveQuantitySchema,
      }),
    )
    .min(1, "Select at least one item to refund")
    .max(100, "Too many items selected for refund"),
  note: z.string().max(255).optional().nullable(),
  refund_note: z.string().max(255).optional().nullable(),
  /** How the money goes back to the customer. */
  method: z.enum(PAYMENT_METHODS).default("cash"),
});

interface SaleRow extends RowDataPacket {
  id: number;
  branch_id: string;
  branch_name: string;
  customer_id: string | null;
  customer_phone: string | null;
  discount_amount: string;
  vat_mode: VatMode;
  vat_amount: string;
  subtotal: string;
  total: string;
  paid: string;
  due: string;
}

interface CustomerRow extends RowDataPacket {
  id: string;
  due: string;
  loyalty_points: number;
}

interface SaleItemRow extends RowDataPacket {
  id: string;
  sale_id: number;
  product_id: string;
  product_name: string;
  quantity: number;
  buy_price: string;
  sell_price: string;
  remaining_net: string;
}

type RefundLine = {
  sale_item_id: string;
  product_id: string;
  product_name: string;
  quantity: number;
  quantity_before: number;
  quantity_after: number;
  gross_amount: number;
  refund_amount: number;
};

type SaleRefundResponse = {
  sale_id: number;
  refund_id: string;
  refund_lines: RefundLine[];
  gross_refund: number;
  refund_amount: number;
  cash_returned: number;
  method: string;
  sale_subtotal_before: number;
  sale_subtotal_after: number;
  sale_total_before: number;
  sale_total_after: number;
  sale_paid_before: number;
  sale_paid_after: number;
  sale_due_before: number;
  sale_due_after: number;
  customer_due_before: number;
  customer_due_after: number;
  loyalty_points_before: number;
  loyalty_points_after: number;
};

type SaleRefundTxResult = {
  replayed: boolean;
  data: SaleRefundResponse;
};

function toMoney(value: unknown) {
  return roundMoney(Number(value ?? 0));
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ saleId: string }> },
) {
  try {
    const user = await requireUserFromRequest(request);
    await assertPermission(user, "sales", "edit");

    const resolvedParams = await params;
    const saleId = parseSaleId(decodeURIComponent(resolvedParams.saleId));

    const payload = await readJson(request, refundSchema);
    const idempotencyKey = readIdempotencyKey(request);
    const idempotencyHash = idempotencyKey
      ? buildIdempotencyHash({ saleId, ...payload })
      : null;

    const result = await withTransaction<SaleRefundTxResult>(async (conn) => {
      if (idempotencyKey && idempotencyHash) {
        const replay = await beginIdempotentRequest<SaleRefundResponse>(conn, {
          userId: user.id,
          scope: "sales.refund",
          key: idempotencyKey,
          requestHash: idempotencyHash,
        });

        if (replay.replayed) {
          return {
            replayed: true,
            data: replay.response,
          };
        }
      }

      const shiftId = await shiftForMoney(conn, user);

      const [saleRows] = await conn.query<SaleRow[]>(
        `SELECT s.id, s.branch_id, b.name AS branch_name, s.customer_id, s.customer_phone, s.discount_amount,
                s.vat_mode, s.vat_amount, s.subtotal, s.total, s.paid, s.due
         FROM sales s
         INNER JOIN branches b ON b.id = s.branch_id
         WHERE s.id = ?
         FOR UPDATE OF s`,
        [saleId],
      );

      const sale = saleRows[0];
      if (!sale) {
        throw new ApiError(404, "Sale not found");
      }

      // The goods and the money come back to the counter that sold them.
      if (sale.branch_id !== user.branch_id) {
        throw new ApiError(409, `This sale was made in ${sale.branch_name}. Refund it there`);
      }

      const requestedItemQuantities = new Map<string, number>();
      for (const item of payload.items) {
        requestedItemQuantities.set(
          item.sale_item_id,
          roundQuantity((requestedItemQuantities.get(item.sale_item_id) ?? 0) + item.quantity),
        );
      }

      // The whole sale is needed, because its last returned line settles the remainder.
      const [saleItemRows] = await conn.query<SaleItemRow[]>(
        `SELECT si.id, si.sale_id, si.product_id, si.product_name, si.quantity, si.buy_price, si.sell_price,
                si.net_total - COALESCE((
                  SELECT SUM(ri.net_total) FROM sale_refund_items ri WHERE ri.sale_item_id = si.id
                ), 0) AS remaining_net
         FROM sale_items si
         WHERE si.sale_id = ?
         ORDER BY si.id
         FOR UPDATE OF si`,
        [sale.id],
      );

      const itemRowById = new Map(saleItemRows.map((row) => [row.id, row]));
      for (const [saleItemId, quantity] of requestedItemQuantities) {
        const saleItem = itemRowById.get(saleItemId);
        if (!saleItem) {
          throw new ApiError(400, "One or more selected sale items are invalid for this sale");
        }

        if (quantity > saleItem.quantity) {
          throw new ApiError(400, `Refund quantity exceeds sold quantity for ${saleItem.product_name}`);
        }
      }

      let customerDueBefore = 0;
      let customerDueAfter = 0;
      let loyaltyPointsBefore = 0;
      let loyaltyPointsAfter = 0;

      let customer: CustomerRow | null = null;
      if (sale.customer_id) {
        const [customerRows] = await conn.query<CustomerRow[]>(
          `SELECT id, due, loyalty_points
           FROM customers
           WHERE id = ?
           LIMIT 1
           FOR UPDATE`,
          [sale.customer_id],
        );

        customer = customerRows[0] ?? null;
      }

      const price = priceRefund({
        sale: {
          subtotal: toMoney(sale.subtotal),
          discountAmount: toMoney(sale.discount_amount),
          vatAmount: toMoney(sale.vat_amount),
          vatMode: sale.vat_mode,
          total: toMoney(sale.total),
        },
        lines: saleItemRows.map((row) => ({
          unitPrice: Number(row.sell_price),
          remainingQuantity: row.quantity,
          remainingNet: toMoney(row.remaining_net),
          refundQuantity: requestedItemQuantities.get(row.id) ?? 0,
        })),
      });

      const refundLines = saleItemRows
        .map((row, index) => ({
          sale_item_id: row.id,
          product_id: row.product_id,
          product_name: row.product_name,
          quantity: requestedItemQuantities.get(row.id) ?? 0,
          quantity_before: row.quantity,
          quantity_after: roundQuantity(row.quantity - (requestedItemQuantities.get(row.id) ?? 0)),
          gross_amount: price.lines[index].gross,
          refund_amount: price.lines[index].refund,
          net_amount: price.lines[index].net,
        }))
        .filter((line) => line.quantity > 0)
        // Same order as checkout, so a sale and a refund cannot block each other.
        .sort((a, b) => (a.product_id < b.product_id ? -1 : 1));

      const grossRefund = price.gross;
      const refundAmount = price.refund;
      const saleSubtotalBefore = toMoney(sale.subtotal);
      const saleTotalBefore = toMoney(sale.total);
      const salePaidBefore = toMoney(sale.paid);
      const saleDueBefore = toMoney(sale.due);
      const saleSubtotalAfter = price.saleAfter.subtotal;
      const saleTotalAfter = price.saleAfter.total;
      const salePaidAfter = toMoney(Math.min(salePaidBefore, saleTotalAfter));
      const saleDueAfter = toMoney(saleTotalAfter - salePaidAfter);
      const cashReturned = toMoney(salePaidBefore - salePaidAfter);
      const dueReduction = toMoney(Math.max(saleDueBefore - saleDueAfter, 0));
      const loyaltyPointReduction = loyaltyPointsFor(saleTotalBefore) - loyaltyPointsFor(saleTotalAfter);

      if (customer) {
        customerDueBefore = toMoney(customer.due);
        customerDueAfter = toMoney(Math.max(customerDueBefore - dueReduction, 0));
        loyaltyPointsBefore = Number(customer.loyalty_points ?? 0);
        loyaltyPointsAfter = Math.max(loyaltyPointsBefore - loyaltyPointReduction, 0);
      }

      const refundId = randomUUID();

      await conn.execute(
        `INSERT INTO sale_refunds (
          id, sale_id, customer_id, refund_note, gross_amount, refund_amount,
          vat_amount, cash_returned, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
        [
          refundId,
          sale.id,
          customer?.id ?? null,
          cleanText(payload.refund_note ?? payload.note),
          grossRefund,
          refundAmount,
          price.vat,
          cashReturned,
          user.id,
        ],
      );

      if (cashReturned > 0) {
        await recordPayment(conn, {
          kind: "refund",
          sourceId: refundId,
          branchId: user.branch_id,
          shiftId,
          saleId: sale.id,
          customerId: customer?.id ?? null,
          method: payload.method,
          amount: -cashReturned,
          userId: user.id,
        });
      }

      const products = await lockProducts(
        conn,
        refundLines.map((line) => line.product_id),
        user.branch_id,
      );

      for (const line of refundLines) {
        const matchingSaleItem = itemRowById.get(line.sale_item_id);

        if (!matchingSaleItem) {
          throw new ApiError(500, "Failed to process refund line item");
        }

        await conn.execute(
          `UPDATE sale_items
           SET quantity = ?, total = ?
           WHERE id = ?`,
          [
            line.quantity_after,
            toMoney(Number(matchingSaleItem.sell_price) * line.quantity_after),
            line.sale_item_id,
          ],
        );

        const product = products.get(line.product_id);
        if (!product) {
          throw new ApiError(404, `Product ${line.product_name} no longer exists`);
        }

        // Everything that is left can always come back, whatever the product is set to now.
        if (line.quantity_after > 0) {
          assertQuantityFits(product, line.quantity);
        }

        await changeStock(conn, {
          product,
          branchId: user.branch_id,
          type: "adjustment",
          change: line.quantity,
          note: `Refund for sale #${sale.id}`,
          userId: user.id,
        });

        await conn.execute(
          `INSERT INTO sale_refund_items (
            id, refund_id, sale_item_id, sale_id, product_id, product_name,
            quantity, buy_price, sell_price, gross_total, refund_total, net_total, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
          [
            randomUUID(),
            refundId,
            line.sale_item_id,
            sale.id,
            line.product_id,
            line.product_name,
            line.quantity,
            matchingSaleItem.buy_price,
            matchingSaleItem.sell_price,
            line.gross_amount,
            line.refund_amount,
            line.net_amount,
          ],
        );
      }

      await conn.execute(
        `UPDATE sales
         SET subtotal = ?, discount_amount = ?, vat_amount = ?, rounding_amount = ?,
             total = ?, paid = ?, due = ?
         WHERE id = ?`,
        [
          saleSubtotalAfter,
          price.saleAfter.discountAmount,
          price.saleAfter.vatAmount,
          price.saleAfter.roundingAmount,
          saleTotalAfter,
          salePaidAfter,
          saleDueAfter,
          sale.id,
        ],
      );

      if (customer) {
        await conn.execute(
          `UPDATE customers
           SET due = ?, loyalty_points = ?, updated_at = NOW()
           WHERE id = ?`,
          [customerDueAfter, loyaltyPointsAfter, customer.id],
        );
      }

      await logAudit(
        {
          action: "Sale Refunded",
          tableName: "sale_refunds",
          recordId: refundId,
          detail: `Refunded ${refundAmount.toFixed(2)} on sale #${sale.id} with ${refundLines.length} item lines`,
          userId: user.id,
          userEmail: user.email,
        },
        request,
        conn,
      );

      const responsePayload: SaleRefundResponse = {
        sale_id: sale.id,
        refund_id: refundId,
        refund_lines: refundLines.map(({ net_amount: _net, ...line }) => line),
        gross_refund: grossRefund,
        refund_amount: refundAmount,
        cash_returned: cashReturned,
        method: payload.method,
        sale_subtotal_before: saleSubtotalBefore,
        sale_subtotal_after: saleSubtotalAfter,
        sale_total_before: saleTotalBefore,
        sale_total_after: saleTotalAfter,
        sale_paid_before: salePaidBefore,
        sale_paid_after: salePaidAfter,
        sale_due_before: saleDueBefore,
        sale_due_after: saleDueAfter,
        customer_due_before: customerDueBefore,
        customer_due_after: customerDueAfter,
        loyalty_points_before: loyaltyPointsBefore,
        loyalty_points_after: loyaltyPointsAfter,
      };

      if (idempotencyKey && idempotencyHash) {
        await completeIdempotentRequest(conn, {
          userId: user.id,
          scope: "sales.refund",
          key: idempotencyKey,
          requestHash: idempotencyHash,
          response: responsePayload,
        });
      }

      return {
        replayed: false,
        data: responsePayload,
      };
    });

    return jsonOk(result.data, result.replayed ? 200 : 201);
  } catch (error) {
    return handleApiError(error);
  }
}

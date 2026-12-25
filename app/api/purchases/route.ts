import { randomUUID } from "crypto";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { roundMoney } from "@/lib/money";
import { logAudit } from "@/lib/server/audit";
import { branchScope } from "@/lib/server/branches";
import { isValidDateKey } from "@/lib/server/business-time";
import { dbQuery } from "@/lib/server/db";
import { ApiError } from "@/lib/server/errors";
import { runOnce } from "@/lib/server/idempotency";
import { assertPermission } from "@/lib/server/permissions";
import {
  lockPurchase,
  lockSupplier,
  paySupplier,
  type PurchaseRow,
  receiveGoods,
  receiveItemSchema,
  supplierPaymentFields,
} from "@/lib/server/purchases";
import { cleanText, likePattern, parsePositiveInt, readJson } from "@/lib/server/request";
import { requireUserFromRequest } from "@/lib/server/require-user";
import { handleApiError, jsonOk } from "@/lib/server/response";
import { assertQuantityFits, lockProducts, requireActiveProduct } from "@/lib/server/stock";
import { moneySchema } from "@/lib/server/payments";

const STATUSES = ["ordered", "partial", "received", "cancelled"];

const purchaseSchema = z
  .object({
    supplier_id: z.string().min(10).max(36),
    /** The number on the supplier's own bill. */
    reference: z.string().trim().max(100).optional().nullable(),
    expected_date: z.string().trim().optional().nullable()
      .refine((value) => !value || isValidDateKey(value), "Use a real date as YYYY-MM-DD"),
    note: z.string().trim().max(500).optional().nullable(),
    items: z
      .array(receiveItemSchema.extend({ unit_cost: moneySchema }))
      .min(1, "Add at least one product")
      .max(300),
    /** The goods are already here, so they go into stock right away. */
    receive_now: z.boolean().default(false),
    payment: z.object(supplierPaymentFields).optional().nullable(),
  })
  .refine((value) => new Set(value.items.map((item) => item.product_id)).size === value.items.length, {
    message: "A product can be in a purchase only once",
    path: ["items"],
  });

interface PurchaseListRow extends PurchaseRow {
  order_total: string;
  received_total: string;
  reference: string | null;
  expected_date: string | null;
  created_at: Date;
  created_by_name: string | null;
  item_count: number;
}

export async function GET(request: NextRequest) {
  try {
    const user = await requireUserFromRequest(request);
    await assertPermission(user, "suppliers", "view");

    const { searchParams } = new URL(request.url);
    const branchId = branchScope(user, searchParams);
    const query = searchParams.get("q")?.trim() ?? "";
    const status = searchParams.get("status")?.trim() ?? "";
    const supplierId = searchParams.get("supplierId")?.trim() ?? "";
    const page = parsePositiveInt(searchParams.get("page"), 1, 1_000_000);
    const pageSize = parsePositiveInt(searchParams.get("pageSize"), 25, 200);

    const conditions = ["(? IS NULL OR p.branch_id = ?)"];
    const values: Array<string | number | null> = [branchId, branchId];
    if (status === "open") {
      conditions.push("p.status IN ('ordered', 'partial')");
    } else if (STATUSES.includes(status)) {
      conditions.push("p.status = ?");
      values.push(status);
    }
    if (supplierId) {
      conditions.push("p.supplier_id = ?");
      values.push(supplierId);
    }
    if (query) {
      conditions.push("(p.id = ? OR s.name LIKE ? OR p.reference LIKE ?)");
      values.push(Number(query.replace(/^#/, "")) || 0, likePattern(query), likePattern(query));
    }

    const from = `FROM purchases p
      INNER JOIN suppliers s ON s.id = p.supplier_id
      INNER JOIN branches b ON b.id = p.branch_id
      LEFT JOIN users u ON u.id = p.created_by
      WHERE ${conditions.join(" AND ")}`;

    const [purchases, countRows] = await Promise.all([
      dbQuery<PurchaseListRow[]>(
        `SELECT p.id, p.supplier_id, s.name AS supplier_name, p.branch_id, b.name AS branch_name,
                p.status, p.order_total, p.reference, p.expected_date, p.created_at,
                u.name AS created_by_name,
                (SELECT COUNT(*) FROM purchase_items i WHERE i.purchase_id = p.id) AS item_count,
                COALESCE((SELECT SUM(IF(r.kind = 'receive', r.total, -r.total))
                          FROM purchase_receipts r WHERE r.purchase_id = p.id), 0) AS received_total
         ${from}
         ORDER BY p.id DESC
         LIMIT ? OFFSET ?`,
        [...values, pageSize, (page - 1) * pageSize],
      ),
      dbQuery<RowDataPacket[]>(`SELECT COUNT(*) AS total ${from}`, values),
    ]);
    const total = Number(countRows[0]?.total ?? 0);

    return jsonOk({
      purchases,
      pagination: {
        page,
        page_size: pageSize,
        total_count: total,
        total_pages: Math.max(1, Math.ceil(total / pageSize)),
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireUserFromRequest(request);
    await assertPermission(user, "suppliers", "add");
    const payload = await readJson(request, purchaseSchema);
    if (payload.receive_now || payload.payment) {
      await assertPermission(user, "suppliers", "edit");
    }

    const result = await runOnce(request, user.id, "purchases.create", payload, async (conn) => {
      const supplier = await lockSupplier(conn, payload.supplier_id);
      if (supplier.is_active !== 1) {
        throw new ApiError(409, "This supplier is no longer active");
      }

      const products = await lockProducts(
        conn,
        payload.items.map((item) => item.product_id),
        user.branch_id,
      );
      const orderTotal = roundMoney(
        payload.items.reduce((sum, item) => sum + roundMoney(item.quantity * item.unit_cost), 0),
      );

      const [created] = await conn.execute<ResultSetHeader>(
        `INSERT INTO purchases (
          supplier_id, branch_id, status, order_total, reference, expected_date, note, created_by, created_at
        ) VALUES (?, ?, 'ordered', ?, ?, ?, ?, ?, NOW())`,
        [
          supplier.id,
          user.branch_id,
          orderTotal,
          cleanText(payload.reference),
          payload.expected_date || null,
          cleanText(payload.note),
          user.id,
        ],
      );
      const purchaseId = created.insertId;

      for (const [index, item] of payload.items.entries()) {
        const product = requireActiveProduct(products, item.product_id);
        assertQuantityFits(product, item.quantity);
        await conn.execute(
          `INSERT INTO purchase_items (id, purchase_id, line_no, product_id, product_name, quantity, unit_cost)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [randomUUID(), purchaseId, index, product.id, product.name, item.quantity, item.unit_cost],
        );
      }

      if (payload.receive_now) {
        await receiveGoods(conn, user, {
          ...(await lockPurchase(conn, purchaseId, user)),
          requested: payload.items,
        });
      }
      if (payload.payment) {
        await paySupplier(conn, user, {
          supplier,
          purchaseId,
          amount: payload.payment.amount,
          method: payload.payment.method,
          reference: payload.payment.reference,
          fromDrawer: payload.payment.from_drawer,
        });
      }

      await logAudit(
        {
          action: payload.receive_now ? "Purchase Received" : "Purchase Ordered",
          tableName: "purchases",
          recordId: String(purchaseId),
          detail: `Purchase #${purchaseId} from ${supplier.name}: ${payload.items.length} products for ${orderTotal.toFixed(2)}, paid ${(payload.payment?.amount ?? 0).toFixed(2)}`,
          userId: user.id,
          userEmail: user.email,
        },
        request,
        conn,
      );

      return { purchase_id: purchaseId, order_total: orderTotal };
    });

    return jsonOk(result.data, result.status);
  } catch (error) {
    return handleApiError(error);
  }
}

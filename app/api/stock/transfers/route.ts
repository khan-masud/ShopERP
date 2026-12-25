import { randomUUID } from "crypto";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { roundQuantity } from "@/lib/quantity";
import { logAudit } from "@/lib/server/audit";
import { branchScope, requireActiveBranch } from "@/lib/server/branches";
import { dbQuery } from "@/lib/server/db";
import { ApiError } from "@/lib/server/errors";
import { runOnce } from "@/lib/server/idempotency";
import { assertPermission } from "@/lib/server/permissions";
import { positiveQuantitySchema } from "@/lib/server/products";
import { cleanText, parsePositiveInt, readJson } from "@/lib/server/request";
import { requireUserFromRequest } from "@/lib/server/require-user";
import { handleApiError, jsonOk } from "@/lib/server/response";
import { assertQuantityFits, changeStock, lockProducts, requireActiveProduct } from "@/lib/server/stock";

const transferSchema = z.object({
  to_branch_id: z.string().min(10).max(36),
  note: z.string().trim().max(255).optional().nullable(),
  items: z
    .array(z.object({ product_id: z.string().min(10).max(36), quantity: positiveQuantitySchema }))
    .min(1, "Add at least one product")
    .max(200),
});

interface TransferRow extends RowDataPacket {
  id: number;
  from_branch: string;
  to_branch: string;
  note: string | null;
  created_at: Date;
  created_by_name: string | null;
}

interface TransferItemRow extends RowDataPacket {
  transfer_id: number;
  product_name: string;
  unit: string;
  quantity: number;
}

export async function GET(request: NextRequest) {
  try {
    const user = await requireUserFromRequest(request);
    await assertPermission(user, "stock", "view");

    const { searchParams } = new URL(request.url);
    const branchId = branchScope(user, searchParams);
    const page = parsePositiveInt(searchParams.get("page"), 1, 1_000_000);
    const pageSize = parsePositiveInt(searchParams.get("pageSize"), 20, 100);
    const where = "WHERE ? IS NULL OR t.from_branch_id = ? OR t.to_branch_id = ?";
    const scope = [branchId, branchId, branchId];

    const [transfers, countRows] = await Promise.all([
      dbQuery<TransferRow[]>(
        `SELECT t.id, f.name AS from_branch, d.name AS to_branch, t.note, t.created_at,
                u.name AS created_by_name
         FROM stock_transfers t
         INNER JOIN branches f ON f.id = t.from_branch_id
         INNER JOIN branches d ON d.id = t.to_branch_id
         LEFT JOIN users u ON u.id = t.created_by
         ${where}
         ORDER BY t.id DESC
         LIMIT ? OFFSET ?`,
        [...scope, pageSize, (page - 1) * pageSize],
      ),
      dbQuery<RowDataPacket[]>(`SELECT COUNT(*) AS total FROM stock_transfers t ${where}`, scope),
    ]);

    const ids = transfers.map((row) => row.id);
    const items = ids.length
      ? await dbQuery<TransferItemRow[]>(
          `SELECT i.transfer_id, i.product_name, p.unit, i.quantity
           FROM stock_transfer_items i
           INNER JOIN products p ON p.id = i.product_id
           WHERE i.transfer_id IN (${ids.map(() => "?").join(", ")})
           ORDER BY i.product_name`,
          ids,
        )
      : [];
    const total = Number(countRows[0]?.total ?? 0);

    return jsonOk({
      transfers: transfers.map((row) => ({
        ...row,
        items: items.filter((item) => item.transfer_id === row.id),
      })),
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

/** Sends goods from the branch someone works in to another one. */
export async function POST(request: NextRequest) {
  try {
    const user = await requireUserFromRequest(request);
    await assertPermission(user, "stock", "edit");
    const payload = await readJson(request, transferSchema);

    if (payload.to_branch_id === user.branch_id) {
      throw new ApiError(422, "Choose another branch to send the goods to");
    }

    const result = await runOnce(request, user.id, "stock.transfer", payload, async (conn) => {
      const target = await requireActiveBranch(payload.to_branch_id, conn);
      const quantities = new Map<string, number>();
      for (const item of payload.items) {
        quantities.set(
          item.product_id,
          roundQuantity((quantities.get(item.product_id) ?? 0) + item.quantity),
        );
      }
      const productIds = [...quantities.keys()];

      const [created] = await conn.execute<ResultSetHeader>(
        `INSERT INTO stock_transfers (from_branch_id, to_branch_id, note, created_by, created_at)
         VALUES (?, ?, ?, ?, NOW())`,
        [user.branch_id, target.id, cleanText(payload.note), user.id],
      );
      const transferId = created.insertId;

      const source = await lockProducts(conn, productIds, user.branch_id);
      for (const [productId, quantity] of quantities) {
        const product = requireActiveProduct(source, productId);
        assertQuantityFits(product, quantity);
        if (product.stock < quantity) {
          throw new ApiError(400, `Insufficient stock for ${product.name}: ${product.stock} left`);
        }

        await changeStock(conn, {
          product,
          branchId: user.branch_id,
          type: "transfer",
          change: -quantity,
          note: `Transfer #${transferId} to ${target.name}`,
          userId: user.id,
        });
        await conn.execute(
          `INSERT INTO stock_transfer_items (id, transfer_id, product_id, product_name, quantity)
           VALUES (?, ?, ?, ?, ?)`,
          [randomUUID(), transferId, product.id, product.name, quantity],
        );
      }

      const destination = await lockProducts(conn, productIds, target.id);
      for (const [productId, quantity] of quantities) {
        await changeStock(conn, {
          product: requireActiveProduct(destination, productId),
          branchId: target.id,
          type: "transfer",
          change: quantity,
          note: `Transfer #${transferId} from ${user.branch_name}`,
          userId: user.id,
        });
      }

      await logAudit(
        {
          action: "Stock Transferred",
          tableName: "stock_transfers",
          recordId: String(transferId),
          detail: `${productIds.length} products sent from ${user.branch_name} to ${target.name}`,
          userId: user.id,
          userEmail: user.email,
        },
        request,
        conn,
      );

      return { transfer_id: transferId };
    });

    return jsonOk(result.data, result.status);
  } catch (error) {
    return handleApiError(error);
  }
}

import type { RowDataPacket } from "mysql2/promise";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { logAudit } from "@/lib/server/audit";
import { dbQuery, withTransaction } from "@/lib/server/db";
import { ApiError } from "@/lib/server/errors";
import { assertPermission } from "@/lib/server/permissions";
import { lockPurchase, type PurchaseItemRow, type PurchaseRow } from "@/lib/server/purchases";
import { parsePurchaseId, readJson } from "@/lib/server/request";
import { requireUserFromRequest } from "@/lib/server/require-user";
import { handleApiError, jsonOk } from "@/lib/server/response";

type RouteContext = { params: Promise<{ purchaseId: string }> };

interface ReceiptRow extends RowDataPacket {
  id: string;
  kind: "receive" | "return";
  total: string;
  note: string | null;
  created_at: Date;
  created_by_name: string | null;
}

interface ReceiptItemRow extends RowDataPacket {
  receipt_id: string;
  product_name: string;
  quantity: number;
  unit_cost: string;
  total: string;
}

export async function GET(request: NextRequest, { params }: RouteContext) {
  try {
    const user = await requireUserFromRequest(request);
    await assertPermission(user, "suppliers", "view");
    const purchaseId = parsePurchaseId((await params).purchaseId);

    const [purchase] = await dbQuery<PurchaseRow[]>(
      `SELECT p.*, s.name AS supplier_name, s.phone AS supplier_phone, s.address AS supplier_address,
              b.name AS branch_name, u.name AS created_by_name
       FROM purchases p
       INNER JOIN suppliers s ON s.id = p.supplier_id
       INNER JOIN branches b ON b.id = p.branch_id
       LEFT JOIN users u ON u.id = p.created_by
       WHERE p.id = ?`,
      [purchaseId],
    );
    if (!purchase || (user.role !== "admin" && purchase.branch_id !== user.branch_id)) {
      throw new ApiError(404, "Purchase not found");
    }

    const [items, receipts, receiptItems] = await Promise.all([
      dbQuery<PurchaseItemRow[]>(
        `SELECT i.*, p.unit, p.allow_fraction
         FROM purchase_items i
         INNER JOIN products p ON p.id = i.product_id
         WHERE i.purchase_id = ?
         ORDER BY i.line_no`,
        [purchaseId],
      ),
      dbQuery<ReceiptRow[]>(
        `SELECT r.id, r.kind, r.total, r.note, r.created_at, u.name AS created_by_name
         FROM purchase_receipts r
         LEFT JOIN users u ON u.id = r.created_by
         WHERE r.purchase_id = ?
         ORDER BY r.created_at, r.id`,
        [purchaseId],
      ),
      dbQuery<ReceiptItemRow[]>(
        `SELECT i.receipt_id, i.product_name, i.quantity, i.unit_cost, i.total
         FROM purchase_receipt_items i
         INNER JOIN purchase_receipts r ON r.id = i.receipt_id
         WHERE r.purchase_id = ?`,
        [purchaseId],
      ),
    ]);

    return jsonOk({
      purchase,
      items,
      receipts: receipts.map((receipt) => ({
        ...receipt,
        items: receiptItems.filter((item) => item.receipt_id === receipt.id),
      })),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

/** Ends an order: "cancel" when nothing came, "close" when the rest will not come. */
export async function PATCH(request: NextRequest, { params }: RouteContext) {
  try {
    const user = await requireUserFromRequest(request);
    const { action } = await readJson(request, z.object({ action: z.enum(["cancel", "close"]) }));
    await assertPermission(user, "suppliers", action === "cancel" ? "delete" : "edit");
    const purchaseId = parsePurchaseId((await params).purchaseId);

    const status = await withTransaction(async (conn) => {
      const { purchase } = await lockPurchase(conn, purchaseId, user);
      if (action === "cancel" && purchase.status !== "ordered") {
        throw new ApiError(409, "Goods of this purchase have come in already, so it cannot be cancelled");
      }
      if (action === "close" && purchase.status !== "partial") {
        throw new ApiError(409, "Only a purchase that came in partly can be closed");
      }

      const next = action === "cancel" ? "cancelled" : "received";
      await conn.execute("UPDATE purchases SET status = ? WHERE id = ?", [next, purchaseId]);
      await logAudit(
        {
          action: action === "cancel" ? "Purchase Cancelled" : "Purchase Closed",
          tableName: "purchases",
          recordId: String(purchaseId),
          detail: `Purchase #${purchaseId} from ${purchase.supplier_name} ${action === "cancel" ? "cancelled" : "closed without the rest of the goods"}`,
          userId: user.id,
          userEmail: user.email,
        },
        request,
        conn,
      );
      return next;
    });

    return jsonOk({ purchase_id: purchaseId, status });
  } catch (error) {
    return handleApiError(error);
  }
}

import type { NextRequest } from "next/server";
import { z } from "zod";
import { logAudit } from "@/lib/server/audit";
import { runOnce } from "@/lib/server/idempotency";
import { assertPermission } from "@/lib/server/permissions";
import {
  lockPurchase,
  lockSupplier,
  paySupplier,
  receiveGoods,
  receiveItemSchema,
  supplierPaymentFields,
} from "@/lib/server/purchases";
import { parsePurchaseId, readJson } from "@/lib/server/request";
import { requireUserFromRequest } from "@/lib/server/require-user";
import { handleApiError, jsonOk } from "@/lib/server/response";

const receiveSchema = z.object({
  items: z.array(receiveItemSchema).min(1, "Enter how much came in").max(300),
  note: z.string().trim().max(255).optional().nullable(),
  payment: z.object(supplierPaymentFields).optional().nullable(),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ purchaseId: string }> },
) {
  try {
    const user = await requireUserFromRequest(request);
    await assertPermission(user, "suppliers", "edit");
    const purchaseId = parsePurchaseId((await params).purchaseId);
    const payload = await readJson(request, receiveSchema);

    const result = await runOnce(request, user.id, "purchases.receive", { purchaseId, ...payload }, async (conn) => {
      const { purchase, items } = await lockPurchase(conn, purchaseId, user);
      const supplier = await lockSupplier(conn, purchase.supplier_id);
      const received = await receiveGoods(conn, user, {
        purchase,
        items,
        requested: payload.items,
        note: payload.note,
      });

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
          action: "Purchase Received",
          tableName: "purchases",
          recordId: String(purchaseId),
          detail: `Goods worth ${received.total.toFixed(2)} received for purchase #${purchaseId} from ${supplier.name}`,
          userId: user.id,
          userEmail: user.email,
        },
        request,
        conn,
      );
      return { purchase_id: purchaseId, status: received.status, total: received.total };
    });

    return jsonOk(result.data, result.status);
  } catch (error) {
    return handleApiError(error);
  }
}

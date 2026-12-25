import type { NextRequest } from "next/server";
import { z } from "zod";
import { logAudit } from "@/lib/server/audit";
import { runOnce } from "@/lib/server/idempotency";
import { assertPermission } from "@/lib/server/permissions";
import { lockPurchase, lockSupplier, receiveItemSchema, returnGoods } from "@/lib/server/purchases";
import { parsePurchaseId, readJson } from "@/lib/server/request";
import { requireUserFromRequest } from "@/lib/server/require-user";
import { handleApiError, jsonOk } from "@/lib/server/response";

const returnSchema = z.object({
  items: z.array(receiveItemSchema.omit({ unit_cost: true })).min(1, "Enter how much goes back").max(300),
  note: z.string().trim().max(255).optional().nullable(),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ purchaseId: string }> },
) {
  try {
    const user = await requireUserFromRequest(request);
    await assertPermission(user, "suppliers", "edit");
    const purchaseId = parsePurchaseId((await params).purchaseId);
    const payload = await readJson(request, returnSchema);

    const result = await runOnce(request, user.id, "purchases.return", { purchaseId, ...payload }, async (conn) => {
      const { purchase, items } = await lockPurchase(conn, purchaseId, user);
      const supplier = await lockSupplier(conn, purchase.supplier_id);
      const returned = await returnGoods(conn, user, {
        purchase,
        items,
        requested: payload.items,
        note: payload.note,
      });

      await logAudit(
        {
          action: "Goods Returned To Supplier",
          tableName: "purchases",
          recordId: String(purchaseId),
          detail: `Goods worth ${returned.total.toFixed(2)} from purchase #${purchaseId} returned to ${supplier.name}`,
          userId: user.id,
          userEmail: user.email,
        },
        request,
        conn,
      );
      return { purchase_id: purchaseId, total: returned.total };
    });

    return jsonOk(result.data, result.status);
  } catch (error) {
    return handleApiError(error);
  }
}

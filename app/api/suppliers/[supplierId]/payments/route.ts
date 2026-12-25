import type { NextRequest } from "next/server";
import { z } from "zod";
import { roundMoney } from "@/lib/money";
import { logAudit } from "@/lib/server/audit";
import { ApiError } from "@/lib/server/errors";
import { runOnce } from "@/lib/server/idempotency";
import { assertPermission } from "@/lib/server/permissions";
import { lockSupplier, paySupplier, supplierPaymentFields } from "@/lib/server/purchases";
import { parseUuid, readJson } from "@/lib/server/request";
import { requireUserFromRequest } from "@/lib/server/require-user";
import { handleApiError, jsonOk } from "@/lib/server/response";

const paymentSchema = z.object({
  ...supplierPaymentFields,
  /** "refund" is money the supplier gives back from an advance or for returned goods. */
  kind: z.enum(["payment", "refund"]).default("payment"),
  note: z.string().trim().max(255).optional().nullable(),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ supplierId: string }> },
) {
  try {
    const user = await requireUserFromRequest(request);
    await assertPermission(user, "suppliers", "edit");
    const supplierId = parseUuid((await params).supplierId, "supplier");
    const payload = await readJson(request, paymentSchema);

    const result = await runOnce(request, user.id, "suppliers.payment", { supplierId, ...payload }, async (conn) => {
      const supplier = await lockSupplier(conn, supplierId);
      const dueBefore = Number(supplier.due);
      const isRefund = payload.kind === "refund";

      if (isRefund && payload.amount > -dueBefore) {
        throw new ApiError(400, "The supplier does not owe the shop this much");
      }

      const amount = isRefund ? -payload.amount : payload.amount;
      const id = await paySupplier(conn, user, {
        supplier,
        purchaseId: null,
        amount,
        method: payload.method,
        reference: payload.reference,
        note: payload.note,
        fromDrawer: payload.from_drawer,
      });
      await logAudit(
        {
          action: isRefund ? "Supplier Refund Received" : "Supplier Paid",
          tableName: "supplier_payments",
          recordId: id,
          detail: `${payload.amount.toFixed(2)} by ${payload.method} ${isRefund ? "from" : "to"} ${supplier.name}`,
          userId: user.id,
          userEmail: user.email,
        },
        request,
        conn,
      );

      return { payment_id: id, due_before: dueBefore, due_after: roundMoney(dueBefore - amount) };
    });

    return jsonOk(result.data, result.status);
  } catch (error) {
    return handleApiError(error);
  }
}

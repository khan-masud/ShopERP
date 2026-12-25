import type { NextRequest } from "next/server";
import { z } from "zod";
import { roundMoney } from "@/lib/money";
import { logAudit } from "@/lib/server/audit";
import { withTransaction } from "@/lib/server/db";
import { ApiError } from "@/lib/server/errors";
import { moneySchema } from "@/lib/server/payments";
import { assertPermission, hasPermission } from "@/lib/server/permissions";
import { cleanText, parseShiftId, readJson } from "@/lib/server/request";
import { requireUserFromRequest } from "@/lib/server/require-user";
import { handleApiError, jsonOk } from "@/lib/server/response";
import { loadShiftCash, lockOpenShift } from "@/lib/server/shifts";

const closeSchema = z.object({
  counted_cash: moneySchema,
  note: z.string().trim().max(255).optional().nullable(),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ shiftId: string }> },
) {
  try {
    const user = await requireUserFromRequest(request);
    const shiftId = parseShiftId((await params).shiftId);
    const payload = await readJson(request, closeSchema);
    const canManage = await hasPermission(user, "shifts", "edit");
    if (!canManage) {
      await assertPermission(user, "shifts", "add");
    }

    const result = await withTransaction(async (conn) => {
      const shift = await lockOpenShift(conn, shiftId);
      const isOwn = shift.user_id === user.id;
      if (!isOwn && (!canManage || (user.role !== "admin" && shift.branch_id !== user.branch_id))) {
        throw new ApiError(404, "Shift not found");
      }

      const { expected_cash: expected } = await loadShiftCash(shiftId, conn);
      const difference = roundMoney(payload.counted_cash - expected);
      await conn.execute(
        `UPDATE shifts
         SET open_user_id = NULL, closed_at = NOW(), closed_by = ?,
             expected_cash = ?, counted_cash = ?, note = ?
         WHERE id = ?`,
        [user.id, expected, payload.counted_cash, cleanText(payload.note), shiftId],
      );
      await logAudit(
        {
          action: "Shift Closed",
          tableName: "shifts",
          recordId: String(shiftId),
          detail: `Shift #${shiftId} of ${shift.user_name} closed: expected ${expected.toFixed(2)}, counted ${payload.counted_cash.toFixed(2)}, difference ${difference.toFixed(2)}`,
          userId: user.id,
          userEmail: user.email,
        },
        request,
        conn,
      );

      return { shift_id: shiftId, expected_cash: expected, counted_cash: payload.counted_cash, difference };
    });

    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}

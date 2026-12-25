import { randomUUID } from "crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { logAudit } from "@/lib/server/audit";
import { businessToday } from "@/lib/server/business-time";
import { ApiError } from "@/lib/server/errors";
import { EXPENSE_CATEGORIES } from "@/lib/server/expenses";
import { runOnce } from "@/lib/server/idempotency";
import { positiveMoneySchema } from "@/lib/server/payments";
import { assertPermission } from "@/lib/server/permissions";
import { parseShiftId, readJson } from "@/lib/server/request";
import { requireUserFromRequest } from "@/lib/server/require-user";
import { handleApiError, jsonOk } from "@/lib/server/response";
import { lockOpenShift } from "@/lib/server/shifts";
import { getShopTimeZone } from "@/lib/server/site-settings";

const cashSchema = z.object({
  direction: z.enum(["in", "out"]),
  amount: positiveMoneySchema,
  reason: z.string().trim().min(2, "Write what the cash is for").max(191),
  /** Also saves the cash that was taken out as an expense of the shop. */
  expense_category: z.enum(EXPENSE_CATEGORIES).optional().nullable(),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ shiftId: string }> },
) {
  try {
    const user = await requireUserFromRequest(request);
    await assertPermission(user, "shifts", "add");
    const shiftId = parseShiftId((await params).shiftId);
    const payload = await readJson(request, cashSchema);
    const category = payload.direction === "out" ? payload.expense_category : null;
    if (category) {
      await assertPermission(user, "expenses", "add");
    }
    const today = businessToday(await getShopTimeZone());

    const result = await runOnce(request, user.id, "shifts.cash", { shiftId, ...payload }, async (conn) => {
      const shift = await lockOpenShift(conn, shiftId);
      if (shift.user_id !== user.id) {
        throw new ApiError(403, "Only the person of this shift can change its cash");
      }

      const expenseId = category ? randomUUID() : null;
      if (expenseId) {
        await conn.execute(
          `INSERT INTO expenses (id, branch_id, title, amount, category, note, expense_date, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
          [
            expenseId,
            shift.branch_id,
            payload.reason,
            payload.amount,
            category ?? null,
            `Paid from the drawer in shift #${shiftId}`,
            today,
            user.id,
          ],
        );
      }

      const id = randomUUID();
      const amount = payload.direction === "in" ? payload.amount : -payload.amount;
      await conn.execute(
        `INSERT INTO shift_cash_movements (id, shift_id, amount, reason, expense_id, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, NOW())`,
        [id, shiftId, amount, payload.reason, expenseId, user.id],
      );
      await logAudit(
        {
          action: payload.direction === "in" ? "Cash Put In Drawer" : "Cash Taken From Drawer",
          tableName: "shift_cash_movements",
          recordId: id,
          detail: `${payload.amount.toFixed(2)} in shift #${shiftId}: ${payload.reason}${category ? ` (expense: ${category})` : ""}`,
          userId: user.id,
          userEmail: user.email,
        },
        request,
        conn,
      );

      return { movement_id: id, expense_id: expenseId };
    });

    return jsonOk(result.data, result.status);
  } catch (error) {
    return handleApiError(error);
  }
}

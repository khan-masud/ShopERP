import type { NextRequest } from "next/server";
import { dbQuery } from "@/lib/server/db";
import { ApiError } from "@/lib/server/errors";
import { assertPermission, hasPermission } from "@/lib/server/permissions";
import { parseShiftId } from "@/lib/server/request";
import { requireUserFromRequest } from "@/lib/server/require-user";
import { handleApiError, jsonOk } from "@/lib/server/response";
import { loadShiftDetail, SHIFT_COLUMNS, SHIFT_JOINS, type ShiftRow } from "@/lib/server/shifts";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ shiftId: string }> },
) {
  try {
    const user = await requireUserFromRequest(request);
    await assertPermission(user, "shifts", "view");
    const shiftId = parseShiftId((await params).shiftId);

    const [shift] = await dbQuery<ShiftRow[]>(
      `SELECT ${SHIFT_COLUMNS} FROM shifts s ${SHIFT_JOINS} WHERE s.id = ?`,
      [shiftId],
    );
    const mayRead =
      shift &&
      (shift.user_id === user.id ||
        user.role === "admin" ||
        (shift.branch_id === user.branch_id && (await hasPermission(user, "shifts", "edit"))));
    if (!mayRead) {
      throw new ApiError(404, "Shift not found");
    }

    return jsonOk(await loadShiftDetail(shift));
  } catch (error) {
    return handleApiError(error);
  }
}

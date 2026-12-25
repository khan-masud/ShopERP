import type { NextRequest } from "next/server";
import { dbQuery } from "@/lib/server/db";
import { requireUserFromRequest } from "@/lib/server/require-user";
import { handleApiError, jsonOk } from "@/lib/server/response";
import { loadShiftDetail, SHIFT_COLUMNS, SHIFT_JOINS, type ShiftRow } from "@/lib/server/shifts";
import { getSiteSettingsProfile } from "@/lib/server/site-settings";

/** The open shift of the person who asks, or null. */
export async function GET(request: NextRequest) {
  try {
    const user = await requireUserFromRequest(request);
    const [[shift], settings] = await Promise.all([
      dbQuery<ShiftRow[]>(
        `SELECT ${SHIFT_COLUMNS} FROM shifts s ${SHIFT_JOINS} WHERE s.open_user_id = ?`,
        [user.id],
      ),
      getSiteSettingsProfile(),
    ]);

    return jsonOk({
      is_required: settings.is_shift_required,
      current: shift ? await loadShiftDetail(shift) : null,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

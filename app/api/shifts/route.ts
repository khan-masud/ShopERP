import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { logAudit } from "@/lib/server/audit";
import { branchScope } from "@/lib/server/branches";
import { dbQuery, withTransaction } from "@/lib/server/db";
import { ApiError } from "@/lib/server/errors";
import { moneySchema } from "@/lib/server/payments";
import { assertPermission, hasPermission } from "@/lib/server/permissions";
import { dayFilter, isDuplicateEntry, parsePositiveInt, readJson } from "@/lib/server/request";
import { requireUserFromRequest } from "@/lib/server/require-user";
import { handleApiError, jsonOk } from "@/lib/server/response";
import { type ShiftRow, SHIFT_COLUMNS, SHIFT_JOINS } from "@/lib/server/shifts";
import { getShopTimeZone } from "@/lib/server/site-settings";

interface SummaryRow extends RowDataPacket {
  total_count: number;
  open_count: number;
  total_short: string;
  total_over: string;
}

/** People see their own shifts. With the edit permission they see everyone's. */
export async function GET(request: NextRequest) {
  try {
    const user = await requireUserFromRequest(request);
    await assertPermission(user, "shifts", "view");
    const canManage = await hasPermission(user, "shifts", "edit");

    const { searchParams } = new URL(request.url);
    const branchId = branchScope(user, searchParams);
    const days = dayFilter(searchParams, "s.opened_at", await getShopTimeZone());
    const page = parsePositiveInt(searchParams.get("page"), 1, 1_000_000);
    const pageSize = parsePositiveInt(searchParams.get("pageSize"), 20, 100);

    const conditions = [...days.conditions];
    const values: Array<string | number | Date | null> = [...days.values];
    if (canManage) {
      conditions.push("(? IS NULL OR s.branch_id = ?)");
      values.push(branchId, branchId);
    } else {
      conditions.push("s.user_id = ?");
      values.push(user.id);
    }
    const where = `WHERE ${conditions.join(" AND ")}`;

    const [shifts, summaryRows] = await Promise.all([
      dbQuery<ShiftRow[]>(
        `SELECT ${SHIFT_COLUMNS} FROM shifts s ${SHIFT_JOINS} ${where}
         ORDER BY s.closed_at IS NULL DESC, s.opened_at DESC, s.id DESC
         LIMIT ? OFFSET ?`,
        [...values, pageSize, (page - 1) * pageSize],
      ),
      dbQuery<SummaryRow[]>(
        `SELECT COUNT(*) AS total_count,
                COALESCE(SUM(s.closed_at IS NULL), 0) AS open_count,
                COALESCE(-SUM(LEAST(s.counted_cash - s.expected_cash, 0)), 0) AS total_short,
                COALESCE(SUM(GREATEST(s.counted_cash - s.expected_cash, 0)), 0) AS total_over
         FROM shifts s ${where}`,
        values,
      ),
    ]);
    const summary = summaryRows[0];
    const total = Number(summary?.total_count ?? 0);

    return jsonOk({
      shifts,
      can_manage: canManage,
      summary: {
        open_count: Number(summary?.open_count ?? 0),
        total_short: Number(summary?.total_short ?? 0),
        total_over: Number(summary?.total_over ?? 0),
      },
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
    await assertPermission(user, "shifts", "add");
    const payload = await readJson(request, z.object({ opening_cash: moneySchema }));

    const shiftId = await withTransaction(async (conn) => {
      const [created] = await conn.execute<ResultSetHeader>(
        `INSERT INTO shifts (branch_id, user_id, open_user_id, opening_cash, opened_at)
         VALUES (?, ?, ?, ?, NOW())`,
        [user.branch_id, user.id, user.id, payload.opening_cash],
      );
      await logAudit(
        {
          action: "Shift Opened",
          tableName: "shifts",
          recordId: String(created.insertId),
          detail: `Shift #${created.insertId} opened in ${user.branch_name} with ${payload.opening_cash.toFixed(2)}`,
          userId: user.id,
          userEmail: user.email,
        },
        request,
        conn,
      );
      return created.insertId;
    });

    return jsonOk({ shift_id: shiftId }, 201);
  } catch (error) {
    return handleApiError(
      isDuplicateEntry(error) ? new ApiError(409, "You already have an open shift") : error,
    );
  }
}

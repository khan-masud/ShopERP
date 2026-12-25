import type { RowDataPacket } from "mysql2/promise";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { hashPassword, verifyAccessToken, verifyPassword } from "@/lib/server/auth";
import { logAudit } from "@/lib/server/audit";
import { getClientIp } from "@/lib/server/client-ip";
import { ACCESS_COOKIE_NAME } from "@/lib/server/constants";
import { dbQuery, withTransaction } from "@/lib/server/db";
import { ApiError } from "@/lib/server/errors";
import { clearLoginAttempts, registerLoginAttempt } from "@/lib/server/login-limit";
import { readJson } from "@/lib/server/request";
import { requireUserFromRequest } from "@/lib/server/require-user";
import { handleApiError, jsonOk } from "@/lib/server/response";
import { endUserSessions } from "@/lib/server/sessions";

const changePasswordSchema = z.object({
  current_password: z.string().min(1).max(100),
  new_password: z.string().min(8, "Password must be at least 8 characters").max(100),
});

interface PasswordRow extends RowDataPacket {
  password_hash: string;
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireUserFromRequest(request);
    const payload = await readJson(request, changePasswordSchema);
    const ip = getClientIp(request);

    await registerLoginAttempt(user.email, ip);

    const rows = await dbQuery<PasswordRow[]>(`SELECT password_hash FROM users WHERE id = ?`, [
      user.id,
    ]);
    if (!rows[0] || !(await verifyPassword(payload.current_password, rows[0].password_hash))) {
      throw new ApiError(422, "Current password is not correct");
    }

    await clearLoginAttempts(user.email, ip);
    const passwordHash = await hashPassword(payload.new_password);
    const session = verifyAccessToken(request.cookies.get(ACCESS_COOKIE_NAME)?.value ?? "");

    await withTransaction(async (conn) => {
      await conn.execute(`UPDATE users SET password_hash = ?, updated_at = NOW() WHERE id = ?`, [
        passwordHash,
        user.id,
      ]);
      await endUserSessions(conn, user.id, session?.sessionId);
      await logAudit(
        {
          action: "Password Changed",
          tableName: "users",
          recordId: user.id,
          detail: `${user.email} changed their password and signed out other devices`,
          userId: user.id,
          userEmail: user.email,
        },
        request,
        conn,
      );
    });

    return jsonOk({ message: "Password changed" });
  } catch (error) {
    return handleApiError(error);
  }
}

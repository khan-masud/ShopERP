import type { RowDataPacket } from "mysql2/promise";
import type { NextRequest } from "next/server";
import {
  clearAuthCookies,
  verifyAccessToken,
} from "@/lib/server/auth";
import { logAudit } from "@/lib/server/audit";
import { ACCESS_COOKIE_NAME, REFRESH_COOKIE_NAME } from "@/lib/server/constants";
import { sha256 } from "@/lib/server/crypto";
import { withTransaction } from "@/lib/server/db";
import { handleApiError, jsonOk } from "@/lib/server/response";
import { endSession } from "@/lib/server/sessions";

interface SessionRow extends RowDataPacket {
  user_id: string;
  session_id: number | null;
}

export async function POST(request: NextRequest) {
  try {
    const refreshToken = request.cookies.get(REFRESH_COOKIE_NAME)?.value;
    const accessPayload = verifyAccessToken(request.cookies.get(ACCESS_COOKIE_NAME)?.value ?? "");

    await withTransaction(async (conn) => {
      const [tokenRows] = refreshToken
        ? await conn.query<SessionRow[]>(
            `SELECT user_id, session_id FROM user_refresh_tokens WHERE token_hash = ? LIMIT 1`,
            [sha256(refreshToken)],
          )
        : [[]];

      // The access token may have expired, so the refresh token also names the session.
      const sessionId = accessPayload?.sessionId ?? tokenRows[0]?.session_id;
      const userId = accessPayload?.sub ?? tokenRows[0]?.user_id;
      if (!sessionId || !userId) {
        return;
      }

      await endSession(conn, sessionId);
      await logAudit(
        {
          action: "Logout",
          tableName: "login_history",
          recordId: String(sessionId),
          detail: `User ${accessPayload?.email ?? userId} logged out`,
          userId,
          userEmail: accessPayload?.email,
        },
        request,
        conn,
      );
    });

    const response = jsonOk({ message: "Logged out" });
    clearAuthCookies(response);
    return response;
  } catch (error) {
    const response = handleApiError(error);
    clearAuthCookies(response);
    return response;
  }
}

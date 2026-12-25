import type { PoolConnection } from "mysql2/promise";

/** Signs a user out everywhere, or everywhere except one session. */
export async function endUserSessions(
  conn: PoolConnection,
  userId: string,
  exceptSessionId?: number,
) {
  await conn.execute(
    `UPDATE user_refresh_tokens
     SET revoked_at = NOW()
     WHERE user_id = ? AND revoked_at IS NULL AND NOT (session_id <=> ?)`,
    [userId, exceptSessionId ?? null],
  );
  await conn.execute(
    `UPDATE login_history
     SET logged_out_at = NOW()
     WHERE user_id = ? AND logged_out_at IS NULL AND NOT (id <=> ?)`,
    [userId, exceptSessionId ?? null],
  );
}

export async function endSession(conn: PoolConnection, sessionId: number) {
  await conn.execute(
    `UPDATE user_refresh_tokens SET revoked_at = NOW() WHERE session_id = ? AND revoked_at IS NULL`,
    [sessionId],
  );
  await conn.execute(
    `UPDATE login_history SET logged_out_at = NOW() WHERE id = ? AND logged_out_at IS NULL`,
    [sessionId],
  );
}

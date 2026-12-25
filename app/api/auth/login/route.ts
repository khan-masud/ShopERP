import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import type { NextRequest } from "next/server";
import { z } from "zod";
import {
  getRefreshTokenExpiryDate,
  setAuthCookies,
  signAccessToken,
  signRefreshToken,
  verifyPassword,
} from "@/lib/server/auth";
import { logAudit } from "@/lib/server/audit";
import { getClientIp } from "@/lib/server/client-ip";
import { sha256 } from "@/lib/server/crypto";
import { dbExecute, dbQuery, withTransaction } from "@/lib/server/db";
import { ApiError } from "@/lib/server/errors";
import { clearLoginAttempts, registerLoginAttempt } from "@/lib/server/login-limit";
import { handleApiError, jsonOk } from "@/lib/server/response";

const loginSchema = z.object({
  email: z.string().trim().email().max(191),
  password: z.string().min(1).max(100),
});

interface UserRow extends RowDataPacket {
  id: string;
  name: string;
  email: string;
  role: "admin" | "staff";
  password_hash: string;
}

// Checked when the account does not exist, so both cases take the same time.
const DUMMY_PASSWORD_HASH = "$2b$10$7EqJtq98hPqEX7fNZaFWoO5M6lNQ2YsmY6hS48fM9vDOMkMt2rtIu";
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => {
      throw new ApiError(400, "Invalid JSON body");
    });

    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(422, parsed.error.issues[0]?.message ?? "Invalid login payload");
    }

    const email = parsed.data.email.toLowerCase().trim();
    const ipAddress = getClientIp(request);
    const userAgent = request.headers.get("user-agent") ?? null;

    await registerLoginAttempt(email, ipAddress);

    const users = await dbQuery<UserRow[]>(
      `SELECT id, name, email, role, password_hash
       FROM users
       WHERE email = ? AND is_active = 1
       LIMIT 1`,
      [email],
    );

    const user = users[0];
    const passwordMatch = await verifyPassword(
      parsed.data.password,
      user?.password_hash ?? DUMMY_PASSWORD_HASH,
    );

    if (!user || !passwordMatch) {
      throw new ApiError(401, "Invalid email or password");
    }

    await clearLoginAttempts(email, ipAddress);

    const authResult = await withTransaction(async (conn) => {
      const [historyResult] = await conn.execute<ResultSetHeader>(
        `INSERT INTO login_history (user_id, ip_address, user_agent, device_label)
         VALUES (?, ?, ?, ?)`,
        [user.id, ipAddress, userAgent, userAgent?.slice(0, 120) ?? null],
      );

      const sessionId = historyResult.insertId;

      const accessToken = signAccessToken({
        sub: user.id,
        email: user.email,
        role: user.role,
        sessionId,
      });

      const refreshToken = signRefreshToken({
        sub: user.id,
        email: user.email,
        role: user.role,
        sessionId,
      });

      const refreshTokenExpiresAt = getRefreshTokenExpiryDate();

      await conn.execute(
        `INSERT INTO user_refresh_tokens (id, user_id, session_id, token_hash, expires_at)
         VALUES (UUID(), ?, ?, ?, ?)`,
        [user.id, sessionId, sha256(refreshToken), refreshTokenExpiresAt],
      );

      await conn.execute(`UPDATE users SET last_login_at = NOW() WHERE id = ?`, [user.id]);

      await logAudit(
        {
          action: "Login",
          tableName: "users",
          recordId: user.id,
          detail: `User ${user.email} logged in`,
          userId: user.id,
          userEmail: user.email,
          ipAddress,
        },
        request,
        conn,
      );

      return { accessToken, refreshToken };
    });

    // Keys only matter while a request may be repeated, so a sign-in is a good time to tidy up.
    await dbExecute(`DELETE FROM idempotency_keys WHERE expires_at < NOW() LIMIT 1000`);

    const response = jsonOk({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });

    setAuthCookies(response, authResult.accessToken, authResult.refreshToken);
    return response;
  } catch (error) {
    return handleApiError(error);
  }
}

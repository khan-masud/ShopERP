import type { RowDataPacket } from "mysql2/promise";
import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import { redirect } from "next/navigation";
import { ACCESS_COOKIE_NAME, type UserRole } from "@/lib/server/constants";
import { verifyAccessToken, type TokenPayload } from "@/lib/server/auth";
import { dbQuery } from "@/lib/server/db";
import { ApiError } from "@/lib/server/errors";

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  /** Where this person works now. An admin can change it, staff cannot. */
  branch_id: string;
  branch_name: string;
};

interface UserRow extends RowDataPacket {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  branch_id: string;
  branch_name: string;
  maintenance_mode: number;
}

/** While the shop is in maintenance only admins can work. */
const isPaused = (row: UserRow) => row.maintenance_mode === 1 && row.role !== "admin";

async function getActiveUser(payload: TokenPayload): Promise<UserRow | null> {
  if (!payload.sessionId) {
    return null;
  }

  const rows = await dbQuery<UserRow[]>(
    `SELECT u.id, u.name, u.email, u.role, b.id AS branch_id, b.name AS branch_name,
            COALESCE((SELECT maintenance_mode FROM site_settings WHERE id = 1), 0) AS maintenance_mode
     FROM users u
     INNER JOIN login_history lh
       ON lh.user_id = u.id AND lh.id = ? AND lh.logged_out_at IS NULL
     INNER JOIN branches b
       ON b.id = COALESCE(u.branch_id, (SELECT id FROM branches WHERE is_default = 1 LIMIT 1))
     WHERE u.id = ? AND u.is_active = 1
     LIMIT 1`,
    [payload.sessionId, payload.sub],
  );

  return rows[0] ?? null;
}

function toSessionUser(row: UserRow): SessionUser {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    branch_id: row.branch_id,
    branch_name: row.branch_name,
  };
}

export async function getUserFromRequest(request: NextRequest) {
  const token = request.cookies.get(ACCESS_COOKIE_NAME)?.value;
  if (!token) {
    return null;
  }

  const payload = verifyAccessToken(token);
  if (!payload?.sub) {
    return null;
  }

  const row = await getActiveUser(payload);
  if (row && isPaused(row)) {
    throw new ApiError(503, "The shop is in maintenance. Please try again later");
  }

  return row ? toSessionUser(row) : null;
}

export async function requireUserFromRequest(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) {
    throw new ApiError(401, "Unauthorized");
  }

  return user;
}

export async function requireAdminFromRequest(request: NextRequest) {
  const user = await requireUserFromRequest(request);
  if (user.role !== "admin") {
    throw new ApiError(403, "Only an admin can do this");
  }

  return user;
}

export async function requireUserForPage() {
  const cookieStore = await cookies();
  const token = cookieStore.get(ACCESS_COOKIE_NAME)?.value;

  if (!token) {
    redirect("/login");
  }

  const payload = verifyAccessToken(token);
  if (!payload?.sub) {
    redirect("/login");
  }

  const user = await getActiveUser(payload);
  if (!user) {
    // The cookie is still valid but its session has ended, so it must be cleared first.
    redirect("/login?ended=1");
  }

  if (isPaused(user)) {
    redirect("/maintenance");
  }

  return toSessionUser(user);
}

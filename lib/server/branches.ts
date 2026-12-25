import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { dbQuery } from "@/lib/server/db";
import { ApiError } from "@/lib/server/errors";
import type { SessionUser } from "@/lib/server/require-user";

export interface BranchRow extends RowDataPacket {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  is_default: number;
  is_active: number;
}

const COLUMNS = "id, name, phone, address, is_default, is_active";

export function listBranches(includeInactive = false) {
  return dbQuery<BranchRow[]>(
    `SELECT ${COLUMNS} FROM branches
     ${includeInactive ? "" : "WHERE is_active = 1"}
     ORDER BY is_default DESC, name`,
  );
}

export async function requireActiveBranch(branchId: string, conn?: PoolConnection) {
  const rows = await dbQuery<BranchRow[]>(
    `SELECT ${COLUMNS} FROM branches WHERE id = ? AND is_active = 1${conn ? " FOR SHARE" : ""}`,
    [branchId],
    conn,
  );
  if (!rows[0]) {
    throw new ApiError(404, "Branch not found");
  }

  return rows[0];
}

/**
 * The branch a list or report is about, or null for all branches. Staff only see their
 * own branch, whatever they ask for.
 */
export function branchScope(user: SessionUser, searchParams: URLSearchParams): string | null {
  if (user.role !== "admin") {
    return user.branch_id;
  }

  const requested = searchParams.get("branchId")?.trim();
  return !requested || requested === "all" ? null : requested;
}

/** An extra SQL condition for a scope, with its values. */
export function branchFilter(branchId: string | null, column: string) {
  return branchId === null
    ? { sql: "", values: [] as string[] }
    : { sql: ` AND ${column} = ?`, values: [branchId] };
}

export function assertCanPlaceStaff(user: SessionUser) {
  if (user.role !== "admin") {
    throw new ApiError(403, "Only an admin can move staff to another branch");
  }
}

/** The cash of an open shift is in a drawer of the old branch, so that shift ends first. */
export async function moveUserToBranch(conn: PoolConnection, userId: string, branchId: string) {
  const branch = await requireActiveBranch(branchId, conn);
  const [open] = await conn.query<RowDataPacket[]>(
    "SELECT id FROM shifts WHERE open_user_id = ? FOR SHARE",
    [userId],
  );
  if (open.length > 0) {
    throw new ApiError(409, "Close the open shift before changing the branch");
  }

  await conn.execute("UPDATE users SET branch_id = ?, updated_at = NOW() WHERE id = ?", [
    branch.id,
    userId,
  ]);
  return branch;
}

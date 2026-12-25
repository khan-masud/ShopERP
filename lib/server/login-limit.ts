import type { RowDataPacket } from "mysql2/promise";
import { dbExecute, dbQuery } from "@/lib/server/db";
import { ApiError } from "@/lib/server/errors";

const WINDOW_MINUTES = 15;
const ANY = "*";

interface AttemptRow extends RowDataPacket {
  attempt_count: number;
}

/**
 * Counts sign-in attempts per account and address, per account and per address.
 * The account limit still holds when an attacker keeps changing address. Addresses
 * the account signed in from before are exempt from it, so nobody can lock the owner
 * out of the shop's own computer.
 */
export async function registerLoginAttempt(email: string, ip: string | null) {
  const address = ip ?? "";
  const buckets: Array<{ email: string; address: string; limit: number }> = [
    { email, address, limit: 5 },
  ];

  if (!(await isKnownAddress(email, address))) {
    buckets.push({ email, address: ANY, limit: 20 });
  }

  if (ip) {
    buckets.push({ email: ANY, address, limit: 50 });
  }

  for (const bucket of buckets) {
    // Counted in one statement before the password is checked, so attempts sent at
    // the same moment cannot slip past the limit.
    await dbExecute(
      `INSERT INTO auth_login_attempts (email, ip_address, attempt_count, first_attempt_at, updated_at)
       VALUES (?, ?, 1, NOW(), NOW())
       ON DUPLICATE KEY UPDATE
         attempt_count = IF(first_attempt_at < NOW() - INTERVAL ${WINDOW_MINUTES} MINUTE, 1, attempt_count + 1),
         first_attempt_at = IF(first_attempt_at < NOW() - INTERVAL ${WINDOW_MINUTES} MINUTE, NOW(), first_attempt_at),
         blocked_until = NULL`,
      [bucket.email, bucket.address],
    );

    const rows = await dbQuery<AttemptRow[]>(
      `SELECT attempt_count FROM auth_login_attempts WHERE email = ? AND ip_address = ?`,
      [bucket.email, bucket.address],
    );

    if (Number(rows[0]?.attempt_count ?? 0) > bucket.limit) {
      throw new ApiError(
        429,
        `Too many failed login attempts. Try again in ${WINDOW_MINUTES} minutes`,
      );
    }
  }
}

async function isKnownAddress(email: string, address: string) {
  const rows = await dbQuery<RowDataPacket[]>(
    `SELECT 1
     FROM login_history lh
     INNER JOIN users u ON u.id = lh.user_id
     WHERE u.email = ? AND COALESCE(lh.ip_address, '') = ?
       AND lh.logged_in_at > NOW() - INTERVAL 30 DAY
     LIMIT 1`,
    [email, address],
  );

  return rows.length > 0;
}

export async function clearLoginAttempts(email: string, ip: string | null) {
  await dbExecute(`DELETE FROM auth_login_attempts WHERE email = ?`, [email]);
  await dbExecute(
    `UPDATE auth_login_attempts SET attempt_count = GREATEST(attempt_count - 1, 0)
     WHERE email = ? AND ip_address = ?`,
    [ANY, ip ?? ""],
  );
  await dbExecute(
    `DELETE FROM auth_login_attempts WHERE updated_at < NOW() - INTERVAL 1 DAY LIMIT 500`,
  );
}

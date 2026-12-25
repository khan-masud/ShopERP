import type { PoolConnection } from "mysql2/promise";
import type { NextRequest } from "next/server";
import { getClientIp } from "@/lib/server/client-ip";
import { dbExecute } from "@/lib/server/db";

type AuditPayload = {
  action: string;
  detail: string;
  tableName?: string | null;
  recordId?: string | null;
  userId?: string | null;
  userEmail?: string | null;
  ipAddress?: string | null;
};

export async function logAudit(
  payload: AuditPayload,
  request?: NextRequest,
  conn?: PoolConnection,
) {
  const detail = payload.detail.slice(0, 5000);
  const ipAddress = payload.ipAddress ?? (request ? getClientIp(request) : null);

  await dbExecute(
    `INSERT INTO audit_logs (
      id, action, table_name, record_id, detail,
      user_id, user_email, ip_address, created_at
    ) VALUES (UUID(), ?, ?, ?, ?, ?, ?, ?, NOW())`,
    [
      payload.action,
      payload.tableName ?? null,
      payload.recordId ?? null,
      detail,
      payload.userId ?? null,
      payload.userEmail ?? null,
      ipAddress,
    ],
    conn,
  );
}

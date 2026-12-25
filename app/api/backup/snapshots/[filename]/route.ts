import type { NextRequest } from "next/server";
import { logAudit } from "@/lib/server/audit";
import {
  backupDownload,
  deleteServerSnapshot,
  readServerSnapshot,
} from "@/lib/server/backup-service";
import { requireAdminFromRequest, type SessionUser } from "@/lib/server/require-user";
import { handleApiError, jsonOk } from "@/lib/server/response";

type Context = { params: Promise<{ filename: string }> };

function record(request: NextRequest, user: SessionUser, action: string, detail: string) {
  return logAudit(
    { action, tableName: "all_tables", detail, userId: user.id, userEmail: user.email },
    request,
  );
}

export async function GET(request: NextRequest, context: Context) {
  try {
    const user = await requireAdminFromRequest(request);
    const { filename } = await context.params;
    const content = await readServerSnapshot(filename);
    await record(request, user, "Backup Downloaded", `Snapshot ${filename} downloaded`);

    return backupDownload(content, filename);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: NextRequest, context: Context) {
  try {
    const user = await requireAdminFromRequest(request);
    const { filename } = await context.params;
    await deleteServerSnapshot(filename);
    await record(request, user, "Backup Deleted", `Snapshot ${filename} deleted`);

    return jsonOk({ message: "Snapshot deleted", filename });
  } catch (error) {
    return handleApiError(error);
  }
}

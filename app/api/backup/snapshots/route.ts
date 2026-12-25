import type { NextRequest } from "next/server";
import { z } from "zod";
import { logAudit } from "@/lib/server/audit";
import { createServerSnapshot, listServerSnapshots } from "@/lib/server/backup-service";
import { readJson } from "@/lib/server/request";
import { requireAdminFromRequest } from "@/lib/server/require-user";
import { handleApiError, jsonOk } from "@/lib/server/response";

const createSnapshotSchema = z.object({
  name: z.string().trim().max(50).optional(),
});

export async function GET(request: NextRequest) {
  try {
    await requireAdminFromRequest(request);
    const snapshots = await listServerSnapshots();

    return jsonOk({ snapshots, total: snapshots.length });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAdminFromRequest(request);
    const { name } = await readJson(request, createSnapshotSchema);
    const snapshot = await createServerSnapshot(user, name);

    await logAudit(
      {
        action: "Backup Created",
        tableName: "all_tables",
        recordId: null,
        detail: `Snapshot ${snapshot.filename} saved on the server (${snapshot.totalRecords} records)`,
        userId: user.id,
        userEmail: user.email,
      },
      request,
    );

    return jsonOk({ snapshot, message: "Snapshot saved" }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}

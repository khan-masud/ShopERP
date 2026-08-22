import type { NextRequest } from "next/server";
import { deleteServerSnapshot, getServerSnapshotFile } from "@/lib/server/backup-service";
import { assertPermission } from "@/lib/server/permissions";
import { requireUserFromRequest } from "@/lib/server/require-user";
import { handleApiError, jsonOk } from "@/lib/server/response";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ filename: string }> },
) {
  try {
    const user = await requireUserFromRequest(request);
    await assertPermission(user, "backup", "view");

    const { filename } = await context.params;
    const payload = await getServerSnapshotFile(filename);

    const jsonString = JSON.stringify(payload, null, 2);

    return new Response(jsonString, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ filename: string }> },
) {
  try {
    const user = await requireUserFromRequest(request);
    await assertPermission(user, "backup", "delete");

    const { filename } = await context.params;
    await deleteServerSnapshot(filename);

    return jsonOk({
      message: "Snapshot deleted successfully",
      filename,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

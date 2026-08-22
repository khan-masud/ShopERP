import type { NextRequest } from "next/server";
import { z } from "zod";
import { createServerSnapshot, listServerSnapshots } from "@/lib/server/backup-service";
import { assertPermission } from "@/lib/server/permissions";
import { requireUserFromRequest } from "@/lib/server/require-user";
import { handleApiError, jsonOk } from "@/lib/server/response";

const createSnapshotSchema = z.object({
  name: z.string().max(50).optional(),
});

export async function GET(request: NextRequest) {
  try {
    const user = await requireUserFromRequest(request);
    await assertPermission(user, "backup", "view");

    const snapshots = await listServerSnapshots();

    return jsonOk({
      snapshots,
      total: snapshots.length,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireUserFromRequest(request);
    await assertPermission(user, "backup", "add");

    const body = await request.json().catch(() => ({}));
    const parsed = createSnapshotSchema.safeParse(body);
    const customName = parsed.success ? parsed.data.name : undefined;

    const snapshot = await createServerSnapshot(user, customName, false);

    return jsonOk({
      snapshot,
      message: "Server database snapshot created successfully",
    });
  } catch (error) {
    return handleApiError(error);
  }
}

import type { NextRequest } from "next/server";
import { z } from "zod";
import {
  getServerSnapshotFile,
  restoreDatabase,
} from "@/lib/server/backup-service";
import { ApiError } from "@/lib/server/errors";
import { assertPermission } from "@/lib/server/permissions";
import { requireUserFromRequest } from "@/lib/server/require-user";
import { handleApiError, jsonOk } from "@/lib/server/response";

const restoreRequestSchema = z.object({
  snapshotFilename: z.string().optional(),
  payload: z.any().optional(),
  password: z.string().optional(),
});

export async function POST(request: NextRequest) {
  try {
    const user = await requireUserFromRequest(request);
    await assertPermission(user, "backup", "edit");

    const body = await request.json().catch(() => {
      throw new ApiError(400, "Invalid JSON request body");
    });

    const parsed = restoreRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(422, "Invalid restore parameters");
    }

    let rawOrEncryptedData: unknown;

    if (parsed.data.snapshotFilename) {
      rawOrEncryptedData = await getServerSnapshotFile(parsed.data.snapshotFilename);
    } else if (parsed.data.payload) {
      rawOrEncryptedData = parsed.data.payload;
    } else {
      throw new ApiError(400, "Please provide either a snapshot filename or a backup payload");
    }

    const result = await restoreDatabase(
      rawOrEncryptedData,
      user,
      parsed.data.password,
      request,
    );

    return jsonOk({
      message: "Database successfully restored from backup",
      ...result,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

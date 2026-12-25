import type { NextRequest } from "next/server";
import { z } from "zod";
import { clearAuthCookies } from "@/lib/server/auth";
import { readServerSnapshot, restoreDatabase } from "@/lib/server/backup-service";
import { ApiError } from "@/lib/server/errors";
import { readJson } from "@/lib/server/request";
import { requireAdminFromRequest } from "@/lib/server/require-user";
import { handleApiError, jsonOk } from "@/lib/server/response";
import { hasValidSameOrigin } from "@/lib/server/same-origin";

const restoreRequestSchema = z.object({
  snapshotFilename: z.string().max(200).optional(),
  payload: z.record(z.string(), z.unknown()).optional(),
  password: z.string().max(200).optional(),
});

export async function POST(request: NextRequest) {
  try {
    // The proxy skips this route, because it would hold a large backup in memory twice.
    if (!hasValidSameOrigin(request.headers)) {
      throw new ApiError(403, "Invalid request origin");
    }

    const user = await requireAdminFromRequest(request);
    const body = await readJson(request, restoreRequestSchema);
    const archive = body.snapshotFilename
      ? JSON.parse(await readServerSnapshot(body.snapshotFilename))
      : body.payload;

    if (!archive) {
      throw new ApiError(400, "Choose a backup file to restore");
    }

    const result = await restoreDatabase(archive, user, body.password, request);
    const response = jsonOk({
      message: "Database restored. Please sign in again",
      ...result,
    });
    clearAuthCookies(response);
    return response;
  } catch (error) {
    return handleApiError(error);
  }
}

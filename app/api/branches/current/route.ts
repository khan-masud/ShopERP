import type { NextRequest } from "next/server";
import { z } from "zod";
import { moveUserToBranch } from "@/lib/server/branches";
import { withTransaction } from "@/lib/server/db";
import { readJson } from "@/lib/server/request";
import { requireAdminFromRequest } from "@/lib/server/require-user";
import { handleApiError, jsonOk } from "@/lib/server/response";

/** An admin moves between branches. Staff stay where an admin has put them. */
export async function PUT(request: NextRequest) {
  try {
    const user = await requireAdminFromRequest(request);
    const { branch_id: branchId } = await readJson(
      request,
      z.object({ branch_id: z.string().min(10).max(36) }),
    );
    const branch = await withTransaction((conn) => moveUserToBranch(conn, user.id, branchId));

    return jsonOk({ branch: { id: branch.id, name: branch.name } });
  } catch (error) {
    return handleApiError(error);
  }
}

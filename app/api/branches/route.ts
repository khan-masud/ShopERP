import { randomUUID } from "crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { logAudit } from "@/lib/server/audit";
import { listBranches } from "@/lib/server/branches";
import { withTransaction } from "@/lib/server/db";
import { ApiError } from "@/lib/server/errors";
import { cleanText, isDuplicateEntry, readJson } from "@/lib/server/request";
import { requireAdminFromRequest, requireUserFromRequest } from "@/lib/server/require-user";
import { handleApiError, jsonOk } from "@/lib/server/response";

const branchSchema = z.object({
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(40).optional().nullable(),
  address: z.string().trim().max(255).optional().nullable(),
});

/** Staff need the names too, to send stock to another branch. */
export async function GET(request: NextRequest) {
  try {
    const user = await requireUserFromRequest(request);
    const includeInactive =
      user.role === "admin" && new URL(request.url).searchParams.get("includeInactive") === "1";

    return jsonOk({ branches: await listBranches(includeInactive), current_branch_id: user.branch_id });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAdminFromRequest(request);
    const payload = await readJson(request, branchSchema);
    const id = randomUUID();

    await withTransaction(async (conn) => {
      await conn.execute(
        "INSERT INTO branches (id, name, phone, address, created_at, updated_at) VALUES (?, ?, ?, ?, NOW(), NOW())",
        [id, payload.name, cleanText(payload.phone), cleanText(payload.address)],
      );
      await logAudit(
        {
          action: "Branch Added",
          tableName: "branches",
          recordId: id,
          detail: `Branch ${payload.name} added`,
          userId: user.id,
          userEmail: user.email,
        },
        request,
        conn,
      );
    });

    return jsonOk({ id }, 201);
  } catch (error) {
    return handleApiError(
      isDuplicateEntry(error) ? new ApiError(409, "There is already a branch with this name") : error,
    );
  }
}

import type { RowDataPacket } from "mysql2/promise";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { logAudit } from "@/lib/server/audit";
import type { BranchRow } from "@/lib/server/branches";
import { withTransaction } from "@/lib/server/db";
import { ApiError } from "@/lib/server/errors";
import { cleanText, isDuplicateEntry, parseUuid, readJson } from "@/lib/server/request";
import { requireAdminFromRequest } from "@/lib/server/require-user";
import { handleApiError, jsonOk } from "@/lib/server/response";

const branchSchema = z.object({
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(40).optional().nullable(),
  address: z.string().trim().max(255).optional().nullable(),
  is_active: z.boolean(),
});

interface BranchUseRow extends RowDataPacket {
  has_stock: number;
  has_staff: number;
  has_shift: number;
  has_order: number;
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ branchId: string }> },
) {
  try {
    const user = await requireAdminFromRequest(request);
    const branchId = parseUuid((await params).branchId, "branch");
    const payload = await readJson(request, branchSchema);

    await withTransaction(async (conn) => {
      const [rows] = await conn.query<BranchRow[]>("SELECT * FROM branches WHERE id = ? FOR UPDATE", [
        branchId,
      ]);
      const branch = rows[0];
      if (!branch) {
        throw new ApiError(404, "Branch not found");
      }

      if (branch.is_active === 1 && !payload.is_active) {
        if (branch.is_default === 1) {
          throw new ApiError(409, "The main branch cannot be closed");
        }

        const [[use]] = await conn.query<BranchUseRow[]>(
          `SELECT
             EXISTS(SELECT 1 FROM branch_stock WHERE branch_id = ? AND stock <> 0) AS has_stock,
             EXISTS(SELECT 1 FROM users WHERE branch_id = ? AND is_active = 1) AS has_staff,
             EXISTS(SELECT 1 FROM shifts WHERE branch_id = ? AND closed_at IS NULL) AS has_shift,
             EXISTS(SELECT 1 FROM purchases WHERE branch_id = ? AND status IN ('ordered', 'partial')) AS has_order`,
          [branchId, branchId, branchId, branchId],
        );
        if (use.has_stock) throw new ApiError(409, "Move the stock of this branch to another branch first");
        if (use.has_staff) throw new ApiError(409, "Move the people of this branch to another branch first");
        if (use.has_shift) throw new ApiError(409, "Close the open shifts of this branch first");
        if (use.has_order) throw new ApiError(409, "Finish or cancel the purchase orders of this branch first");
      }

      await conn.execute(
        "UPDATE branches SET name = ?, phone = ?, address = ?, is_active = ?, updated_at = NOW() WHERE id = ?",
        [payload.name, cleanText(payload.phone), cleanText(payload.address), payload.is_active, branchId],
      );
      await logAudit(
        {
          action: "Branch Updated",
          tableName: "branches",
          recordId: branchId,
          detail: `Branch ${branch.name} saved as ${payload.name} (${payload.is_active ? "open" : "closed"})`,
          userId: user.id,
          userEmail: user.email,
        },
        request,
        conn,
      );
    });

    return jsonOk({ id: branchId });
  } catch (error) {
    return handleApiError(
      isDuplicateEntry(error) ? new ApiError(409, "There is already a branch with this name") : error,
    );
  }
}

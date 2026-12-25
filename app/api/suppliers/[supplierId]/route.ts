import type { RowDataPacket } from "mysql2/promise";
import type { NextRequest } from "next/server";
import { logAudit } from "@/lib/server/audit";
import { dbQuery, withTransaction } from "@/lib/server/db";
import { ApiError } from "@/lib/server/errors";
import { assertPermission } from "@/lib/server/permissions";
import { lockSupplier, type SupplierRow } from "@/lib/server/purchases";
import { cleanText, isDuplicateEntry, parseUuid, readJson } from "@/lib/server/request";
import { requireUserFromRequest } from "@/lib/server/require-user";
import { handleApiError, jsonOk } from "@/lib/server/response";
import { loadSupplierStatement, supplierFieldsSchema } from "@/lib/server/suppliers";

type RouteContext = { params: Promise<{ supplierId: string }> };

export async function GET(request: NextRequest, { params }: RouteContext) {
  try {
    const user = await requireUserFromRequest(request);
    await assertPermission(user, "suppliers", "view");
    const supplierId = parseUuid((await params).supplierId, "supplier");

    const [supplier] = await dbQuery<SupplierRow[]>("SELECT * FROM suppliers WHERE id = ?", [supplierId]);
    if (!supplier) {
      throw new ApiError(404, "Supplier not found");
    }

    return jsonOk({
      supplier,
      entries: await loadSupplierStatement(supplierId, Number(supplier.due)),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PUT(request: NextRequest, { params }: RouteContext) {
  try {
    const user = await requireUserFromRequest(request);
    await assertPermission(user, "suppliers", "edit");
    const supplierId = parseUuid((await params).supplierId, "supplier");
    const payload = await readJson(request, supplierFieldsSchema);

    await withTransaction(async (conn) => {
      const supplier = await lockSupplier(conn, supplierId);
      await conn.execute(
        "UPDATE suppliers SET name = ?, phone = ?, address = ?, note = ?, is_active = 1, updated_at = NOW() WHERE id = ?",
        [
          payload.name,
          cleanText(payload.phone),
          cleanText(payload.address),
          cleanText(payload.note),
          supplierId,
        ],
      );
      await logAudit(
        {
          action: "Supplier Updated",
          tableName: "suppliers",
          recordId: supplierId,
          detail: `Supplier ${supplier.name} saved as ${payload.name}`,
          userId: user.id,
          userEmail: user.email,
        },
        request,
        conn,
      );
    });

    return jsonOk({ id: supplierId });
  } catch (error) {
    return handleApiError(
      isDuplicateEntry(error) ? new ApiError(409, "There is already a supplier with this name") : error,
    );
  }
}

/** Hides the supplier. The history stays. */
export async function DELETE(request: NextRequest, { params }: RouteContext) {
  try {
    const user = await requireUserFromRequest(request);
    await assertPermission(user, "suppliers", "delete");
    const supplierId = parseUuid((await params).supplierId, "supplier");

    await withTransaction(async (conn) => {
      const supplier = await lockSupplier(conn, supplierId);
      if (Number(supplier.due) !== 0) {
        throw new ApiError(409, "Settle the account of this supplier first");
      }

      const [open] = await conn.query<RowDataPacket[]>(
        "SELECT id FROM purchases WHERE supplier_id = ? AND status IN ('ordered', 'partial') LIMIT 1",
        [supplierId],
      );
      if (open.length > 0) {
        throw new ApiError(409, "Finish or cancel the open orders of this supplier first");
      }

      await conn.execute("UPDATE suppliers SET is_active = 0, updated_at = NOW() WHERE id = ?", [
        supplierId,
      ]);
      await logAudit(
        {
          action: "Supplier Deleted",
          tableName: "suppliers",
          recordId: supplierId,
          detail: `Supplier ${supplier.name} marked inactive`,
          userId: user.id,
          userEmail: user.email,
        },
        request,
        conn,
      );
    });

    return jsonOk({ id: supplierId });
  } catch (error) {
    return handleApiError(error);
  }
}

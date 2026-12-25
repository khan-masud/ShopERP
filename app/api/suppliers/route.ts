import { randomUUID } from "crypto";
import type { RowDataPacket } from "mysql2/promise";
import type { NextRequest } from "next/server";
import { logAudit } from "@/lib/server/audit";
import { dbQuery, withTransaction } from "@/lib/server/db";
import { ApiError } from "@/lib/server/errors";
import { moneySchema } from "@/lib/server/payments";
import { assertPermission } from "@/lib/server/permissions";
import type { SupplierRow } from "@/lib/server/purchases";
import { cleanText, isDuplicateEntry, likePattern, parsePositiveInt, readJson } from "@/lib/server/request";
import { requireUserFromRequest } from "@/lib/server/require-user";
import { handleApiError, jsonOk } from "@/lib/server/response";
import { supplierFieldsSchema } from "@/lib/server/suppliers";

interface SupplierListRow extends SupplierRow {
  open_orders: number;
  last_received_at: Date | null;
}

interface SummaryRow extends RowDataPacket {
  total_count: number;
  total_due: string;
  due_count: number;
  total_advance: string;
}

export async function GET(request: NextRequest) {
  try {
    const user = await requireUserFromRequest(request);
    await assertPermission(user, "suppliers", "view");

    const { searchParams } = new URL(request.url);
    const query = searchParams.get("q")?.trim() ?? "";
    const page = parsePositiveInt(searchParams.get("page"), 1, 1_000_000);
    const pageSize = parsePositiveInt(searchParams.get("pageSize"), 25, 500);

    const conditions = [searchParams.get("includeInactive") === "1" ? "1 = 1" : "s.is_active = 1"];
    const values: string[] = [];
    if (query) {
      conditions.push("(s.name LIKE ? OR s.phone LIKE ?)");
      values.push(likePattern(query), likePattern(query));
    }
    if (searchParams.get("dueOnly") === "1") {
      conditions.push("s.due > 0");
    }
    const where = `WHERE ${conditions.join(" AND ")}`;

    const [suppliers, summaryRows] = await Promise.all([
      dbQuery<SupplierListRow[]>(
        `SELECT s.*,
                (SELECT COUNT(*) FROM purchases p
                 WHERE p.supplier_id = s.id AND p.status IN ('ordered', 'partial')) AS open_orders,
                (SELECT MAX(r.created_at) FROM purchase_receipts r
                 WHERE r.supplier_id = s.id AND r.kind = 'receive') AS last_received_at
         FROM suppliers s
         ${where}
         ORDER BY s.due DESC, s.name
         LIMIT ? OFFSET ?`,
        [...values, pageSize, (page - 1) * pageSize],
      ),
      dbQuery<SummaryRow[]>(
        `SELECT COUNT(*) AS total_count,
                COALESCE(SUM(GREATEST(s.due, 0)), 0) AS total_due,
                COALESCE(SUM(s.due > 0), 0) AS due_count,
                COALESCE(-SUM(LEAST(s.due, 0)), 0) AS total_advance
         FROM suppliers s
         ${where}`,
        values,
      ),
    ]);
    const summary = summaryRows[0];
    const total = Number(summary?.total_count ?? 0);

    return jsonOk({
      suppliers,
      summary: {
        total_due: Number(summary?.total_due ?? 0),
        due_count: Number(summary?.due_count ?? 0),
        total_advance: Number(summary?.total_advance ?? 0),
      },
      pagination: {
        page,
        page_size: pageSize,
        total_count: total,
        total_pages: Math.max(1, Math.ceil(total / pageSize)),
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}

const createSupplierSchema = supplierFieldsSchema.extend({
  /** What the shop already owed before it started using this list. */
  opening_due: moneySchema.default(0),
});

export async function POST(request: NextRequest) {
  try {
    const user = await requireUserFromRequest(request);
    await assertPermission(user, "suppliers", "add");
    const payload = await readJson(request, createSupplierSchema);
    const id = randomUUID();

    await withTransaction(async (conn) => {
      await conn.execute(
        `INSERT INTO suppliers (id, name, phone, address, note, opening_due, due, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NOW(), NOW())`,
        [
          id,
          payload.name,
          cleanText(payload.phone),
          cleanText(payload.address),
          cleanText(payload.note),
          payload.opening_due,
          payload.opening_due,
        ],
      );
      await logAudit(
        {
          action: "Supplier Added",
          tableName: "suppliers",
          recordId: id,
          detail: `Supplier ${payload.name} added with opening due ${payload.opening_due.toFixed(2)}`,
          userId: user.id,
          userEmail: user.email,
        },
        request,
        conn,
      );
    });

    return jsonOk({ id, name: payload.name }, 201);
  } catch (error) {
    return handleApiError(
      isDuplicateEntry(error) ? new ApiError(409, "There is already a supplier with this name") : error,
    );
  }
}

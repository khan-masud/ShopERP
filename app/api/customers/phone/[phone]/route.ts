import type { RowDataPacket } from "mysql2/promise";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { logAudit } from "@/lib/server/audit";
import { dbQuery, withTransaction } from "@/lib/server/db";
import { ApiError } from "@/lib/server/errors";
import { assertPermission } from "@/lib/server/permissions";
import { cleanText, readJson } from "@/lib/server/request";
import { requireUserFromRequest } from "@/lib/server/require-user";
import { handleApiError, jsonError, jsonOk } from "@/lib/server/response";

interface CustomerRow extends RowDataPacket {
  id: string;
  name: string | null;
  phone: string;
  address: string | null;
  note: string | null;
  type: "VIP" | "Regular" | "Wholesale";
  due: string;
  loyalty_points: number;
  is_active: number;
  created_at: Date;
  updated_at: Date;
}

interface SaleRow extends RowDataPacket {
  id: number;
  total: string;
  paid: string;
  due: string;
  discount_percent: string;
  created_at: Date;
}

interface DuePaymentRow extends RowDataPacket {
  id: string;
  sale_id: number | null;
  amount: string;
  method: string;
  note: string | null;
  created_at: Date;
  created_by_name: string | null;
}

interface SummaryRow extends RowDataPacket {
  sale_count: number;
  total_sales: string;
  total_paid: string;
  total_due: string;
  total_due_paid: string;
  last_sale_at: Date | null;
}

function decodePhone(phoneParam: string) {
  return decodeURIComponent(phoneParam).trim();
}

const updateCustomerSchema = z.object({
  phone: z.string().trim().min(8, "Phone number must be at least 8 digits").max(40),
  name: z.string().max(191).nullable().optional(),
  address: z.string().max(255).nullable().optional(),
  note: z.string().max(2000).nullable().optional(),
  type: z.enum(["VIP", "Regular", "Wholesale"]).optional(),
});

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ phone: string }> },
) {
  try {
    const user = await requireUserFromRequest(request);
    await assertPermission(user, "customers", "view");

    const resolvedParams = await params;
    const phone = decodePhone(resolvedParams.phone);

    if (!phone) {
      throw new ApiError(400, "Customer phone is required");
    }

    const customerRows = await dbQuery<CustomerRow[]>(
      `SELECT id, name, phone, address, note, type, due, loyalty_points, is_active, created_at, updated_at
       FROM customers
       WHERE phone = ?
       LIMIT 1`,
      [phone],
    );

    const customer = customerRows[0];
    if (!customer) {
      throw new ApiError(404, "Customer not found");
    }

    const [sales, outstandingSales, duePayments, summaryRows] = await Promise.all([
      dbQuery<SaleRow[]>(
        `SELECT id, total, paid, due, discount_percent, created_at
         FROM sales
         WHERE customer_id = ?
         ORDER BY created_at DESC
         LIMIT 100`,
        [customer.id],
      ),
      dbQuery<SaleRow[]>(
        `SELECT id, total, paid, due, discount_percent, created_at
         FROM sales
         WHERE customer_id = ? AND due > 0
         ORDER BY created_at ASC, id ASC
         LIMIT 500`,
        [customer.id],
      ),
      dbQuery<DuePaymentRow[]>(
        `SELECT dp.id, dp.sale_id, dp.amount, dp.method, dp.note, dp.created_at, u.name AS created_by_name
         FROM due_payments dp
         LEFT JOIN users u ON u.id = dp.created_by
         WHERE dp.customer_id = ?
         ORDER BY dp.created_at DESC
         LIMIT 100`,
        [customer.id],
      ),
      dbQuery<SummaryRow[]>(
        `SELECT
           COUNT(s.id) AS sale_count,
           COALESCE(SUM(s.total), 0) AS total_sales,
           COALESCE(SUM(s.paid), 0) AS total_paid,
           COALESCE(SUM(s.due), 0) AS total_due,
           COALESCE((SELECT SUM(dp.amount) FROM due_payments dp WHERE dp.customer_id = ?), 0) AS total_due_paid,
           MAX(s.created_at) AS last_sale_at
         FROM sales s
         WHERE s.customer_id = ?`,
        [customer.id, customer.id],
      ),
    ]);

    return jsonOk({
      customer,
      summary: summaryRows[0] ?? {
        sale_count: 0,
        total_sales: "0.00",
        total_paid: "0.00",
        total_due: "0.00",
        total_due_paid: "0.00",
        last_sale_at: null,
      },
      sales,
      outstanding_sales: outstandingSales,
      due_payments: duePayments,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ phone: string }> },
) {
  try {
    const user = await requireUserFromRequest(request);
    await assertPermission(user, "customers", "edit");

    const resolvedParams = await params;
    const currentPhone = decodePhone(resolvedParams.phone);

    if (!currentPhone) {
      throw new ApiError(400, "Customer phone is required");
    }

    const payload = await readJson(request, updateCustomerSchema);

    const updatedCustomer = await withTransaction(async (conn) => {
      const columns = `id, name, phone, address, note, type, due, loyalty_points, is_active, created_at, updated_at`;
      const [currentRows] = await conn.query<CustomerRow[]>(
        `SELECT ${columns} FROM customers WHERE phone = ? LIMIT 1 FOR UPDATE`,
        [currentPhone],
      );

      const existing = currentRows[0];
      if (!existing) {
        throw new ApiError(404, "Customer not found");
      }

      const next = {
        phone: payload.phone,
        name: cleanText(payload.name),
        address: cleanText(payload.address),
        note: cleanText(payload.note),
        type: payload.type ?? existing.type,
      };

      await conn.execute(
        `UPDATE customers
         SET phone = ?, name = ?, address = ?, note = ?, type = ?, updated_at = NOW()
         WHERE id = ?`,
        [next.phone, next.name, next.address, next.note, next.type, existing.id],
      );

      const changes = (Object.keys(next) as Array<keyof typeof next>)
        .filter((key) => (existing[key] ?? null) !== next[key])
        .map((key) => `${key}: "${existing[key] ?? ""}" -> "${next[key] ?? ""}"`);

      await logAudit(
        {
          action: "Customer Updated",
          tableName: "customers",
          recordId: existing.id,
          detail: `Customer ${existing.phone} updated. ${changes.join("; ") || "No changes"}`,
          userId: user.id,
          userEmail: user.email,
        },
        request,
        conn,
      );

      const [updatedRows] = await conn.query<CustomerRow[]>(
        `SELECT ${columns} FROM customers WHERE id = ?`,
        [existing.id],
      );

      return updatedRows[0];
    });

    return jsonOk({ customer: updatedCustomer });
  } catch (error) {
    if ((error as { code?: string }).code === "ER_DUP_ENTRY") {
      return jsonError("Phone already exists for another customer", 409);
    }

    return handleApiError(error);
  }
}

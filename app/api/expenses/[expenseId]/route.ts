import type { RowDataPacket } from "mysql2/promise";
import type { NextRequest } from "next/server";
import { logAudit } from "@/lib/server/audit";
import { roundMoney } from "@/lib/money";
import { withTransaction } from "@/lib/server/db";
import { ApiError } from "@/lib/server/errors";
import { expenseSchema } from "@/lib/server/expenses";
import { assertPermission } from "@/lib/server/permissions";
import { cleanText, readJson } from "@/lib/server/request";
import { requireUserFromRequest } from "@/lib/server/require-user";
import { handleApiError, jsonOk } from "@/lib/server/response";

interface ExpenseRow extends RowDataPacket {
  id: string;
  title: string;
  amount: string;
  category: string;
  note: string | null;
  expense_date: string | Date;
  created_at: Date;
  created_by_name: string | null;
  is_deleted: number;
}

function parseExpenseId(value: string) {
  const expenseId = decodeURIComponent(value).trim();

  if (!/^[0-9a-fA-F-]{36}$/.test(expenseId)) {
    throw new ApiError(400, "Invalid expense id");
  }

  return expenseId;
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ expenseId: string }> },
) {
  try {
    const user = await requireUserFromRequest(request);
    await assertPermission(user, "expenses", "delete");

    const resolvedParams = await params;
    const expenseId = parseExpenseId(resolvedParams.expenseId);

    const deleted = await withTransaction(async (conn) => {
      const [rows] = await conn.query<ExpenseRow[]>(
        `SELECT id, title, amount, category, is_deleted
         FROM expenses
         WHERE id = ? AND is_deleted = 0
         LIMIT 1
         FOR UPDATE`,
        [expenseId],
      );

      const row = rows[0];
      if (!row) {
        throw new ApiError(404, "Expense not found");
      }

      await conn.execute(
        `UPDATE expenses
         SET is_deleted = 1, deleted_at = NOW(), deleted_by = ?
         WHERE id = ?`,
        [user.id, expenseId],
      );

      await logAudit(
        {
          action: "Expense Deleted",
          tableName: "expenses",
          recordId: expenseId,
          detail: `Expense ${row.title} deleted (${row.category}) amount ${row.amount}`,
          userId: user.id,
          userEmail: user.email,
        },
        request,
        conn,
      );

      return row;
    });

    return jsonOk({ expense: deleted });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ expenseId: string }> },
) {
  try {
    const user = await requireUserFromRequest(request);
    await assertPermission(user, "expenses", "edit");

    const resolvedParams = await params;
    const expenseId = parseExpenseId(resolvedParams.expenseId);

    const payload = await readJson(request, expenseSchema);
    const expenseDate = payload.expense_date;

    const updatedExpense = await withTransaction(async (conn) => {
      const [rows] = await conn.query<ExpenseRow[]>(
        `SELECT id, title, amount, category, note, expense_date, created_at, is_deleted
         FROM expenses
         WHERE id = ? AND is_deleted = 0
         LIMIT 1
         FOR UPDATE`,
        [expenseId],
      );

      const existing = rows[0];
      if (!existing) {
        throw new ApiError(404, "Expense not found");
      }

      await conn.execute(
        `UPDATE expenses
         SET title = ?, amount = ?, category = ?, note = ?, expense_date = ?
         WHERE id = ?`,
        [
          payload.title.trim(),
          roundMoney(payload.amount),
          payload.category,
          cleanText(payload.note),
          expenseDate,
          expenseId,
        ],
      );

      const [updatedRows] = await conn.query<ExpenseRow[]>(
        `SELECT
           e.id,
           e.title,
           e.amount,
           e.category,
           e.note,
           e.expense_date,
           e.created_at,
           u.name AS created_by_name,
           e.is_deleted
         FROM expenses e
         LEFT JOIN users u ON u.id = e.created_by
         WHERE e.id = ?
         LIMIT 1`,
        [expenseId],
      );

      await logAudit(
        {
          action: "Expense Updated",
          tableName: "expenses",
          recordId: expenseId,
          detail: `Expense updated from ${existing.title} (${existing.category}) amount ${existing.amount} to ${payload.title} (${payload.category}) amount ${payload.amount.toFixed(2)}`,
          userId: user.id,
          userEmail: user.email,
        },
        request,
        conn,
      );

      return updatedRows[0] ?? null;
    });

    return jsonOk({ expense: updatedExpense });
  } catch (error) {
    return handleApiError(error);
  }
}

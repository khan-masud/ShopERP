import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { roundMoney } from "@/lib/money";
import { dbQuery } from "@/lib/server/db";
import { ApiError } from "@/lib/server/errors";
import type { SessionUser } from "@/lib/server/require-user";

interface OpenShiftRow extends RowDataPacket {
  id: number;
  branch_id: string;
}

/**
 * The shift that money taken by this person belongs to, or null when they have none.
 * The row stays locked for reading, so a shift cannot be closed while a sale that
 * belongs to it is still being saved.
 */
export async function shiftForMoney(conn: PoolConnection, user: SessionUser) {
  const [rows] = await conn.query<OpenShiftRow[]>(
    "SELECT id, branch_id FROM shifts WHERE open_user_id = ? FOR SHARE",
    [user.id],
  );

  if (rows[0]) {
    return rows[0].id;
  }

  const [settings] = await conn.query<RowDataPacket[]>(
    "SELECT is_shift_required FROM site_settings WHERE id = 1",
  );
  if (settings[0]?.is_shift_required === 1) {
    throw new ApiError(409, "Open your shift before you take or give money");
  }

  return null;
}

/**
 * The shift that was running when a sale was made without a connection. It can be
 * closed by now, and then its expected cash has to be worked out again.
 */
export async function shiftAt(conn: PoolConnection, user: SessionUser, at: Date) {
  const [rows] = await conn.query<(OpenShiftRow & { closed_at: Date | null })[]>(
    `SELECT id, branch_id, closed_at FROM shifts
     WHERE user_id = ? AND opened_at <= ? AND (closed_at IS NULL OR closed_at >= ?)
     ORDER BY opened_at DESC
     LIMIT 1
     FOR UPDATE`,
    [user.id, at, at],
  );

  return rows[0] ? { id: rows[0].id, isClosed: rows[0].closed_at !== null } : null;
}

export async function refreshClosedShift(conn: PoolConnection, shiftId: number) {
  const { expected_cash: expected } = await loadShiftCash(shiftId, conn);
  await conn.execute("UPDATE shifts SET expected_cash = ? WHERE id = ?", [expected, shiftId]);
}

interface CashRow extends RowDataPacket {
  opening_cash: string;
  sale_cash: string;
  due_cash: string;
  refund_cash: string;
  cash_in: string;
  cash_out: string;
  supplier_cash: string;
}

export type ShiftCash = {
  opening_cash: number;
  sale_cash: number;
  due_cash: number;
  refund_cash: number;
  cash_in: number;
  cash_out: number;
  supplier_cash: number;
  expected_cash: number;
};

/** What should be in the drawer, and where it came from. */
export async function loadShiftCash(shiftId: number, conn?: PoolConnection): Promise<ShiftCash> {
  const rows = await dbQuery<CashRow[]>(
    `SELECT s.opening_cash,
            COALESCE(p.sale_cash, 0) AS sale_cash,
            COALESCE(p.due_cash, 0) AS due_cash,
            COALESCE(p.refund_cash, 0) AS refund_cash,
            COALESCE(m.cash_in, 0) AS cash_in,
            COALESCE(m.cash_out, 0) AS cash_out,
            COALESCE((SELECT SUM(amount) FROM supplier_payments
                      WHERE shift_id = s.id AND method = 'cash'), 0) AS supplier_cash
     FROM shifts s
     LEFT JOIN (
       SELECT shift_id,
              SUM(IF(kind = 'sale', amount, 0)) AS sale_cash,
              SUM(IF(kind = 'due', amount, 0)) AS due_cash,
              -SUM(IF(kind = 'refund', amount, 0)) AS refund_cash
       FROM payment_entries
       WHERE shift_id = ? AND method = 'cash'
       GROUP BY shift_id
     ) p ON p.shift_id = s.id
     LEFT JOIN (
       SELECT shift_id,
              SUM(GREATEST(amount, 0)) AS cash_in,
              -SUM(LEAST(amount, 0)) AS cash_out
       FROM shift_cash_movements
       WHERE shift_id = ?
       GROUP BY shift_id
     ) m ON m.shift_id = s.id
     WHERE s.id = ?`,
    [shiftId, shiftId, shiftId],
    conn,
  );

  const row = rows[0];
  if (!row) {
    throw new ApiError(404, "Shift not found");
  }

  const cash = {
    opening_cash: Number(row.opening_cash),
    sale_cash: Number(row.sale_cash),
    due_cash: Number(row.due_cash),
    refund_cash: Number(row.refund_cash),
    cash_in: Number(row.cash_in),
    cash_out: Number(row.cash_out),
    supplier_cash: Number(row.supplier_cash),
  };

  return {
    ...cash,
    expected_cash: roundMoney(
      cash.opening_cash +
        cash.sale_cash +
        cash.due_cash +
        cash.cash_in -
        cash.refund_cash -
        cash.cash_out -
        cash.supplier_cash,
    ),
  };
}

export interface ShiftRow extends RowDataPacket {
  id: number;
  branch_id: string;
  branch_name: string;
  user_id: string;
  user_name: string;
  opening_cash: string;
  opened_at: Date;
  closed_at: Date | null;
  closed_by_name: string | null;
  expected_cash: string | null;
  counted_cash: string | null;
  note: string | null;
}

export const SHIFT_COLUMNS = `
  s.id, s.branch_id, b.name AS branch_name, s.user_id, u.name AS user_name, s.opening_cash,
  s.opened_at, s.closed_at, c.name AS closed_by_name, s.expected_cash, s.counted_cash, s.note`;
export const SHIFT_JOINS = `
  INNER JOIN branches b ON b.id = s.branch_id
  INNER JOIN users u ON u.id = s.user_id
  LEFT JOIN users c ON c.id = s.closed_by`;

interface MethodTotalRow extends RowDataPacket {
  method: string;
  entry_count: number;
  amount: string;
}

interface CashMovementRow extends RowDataPacket {
  id: string;
  amount: string;
  reason: string;
  created_at: Date;
}

interface SaleTotalRow extends RowDataPacket {
  sale_count: number;
}

/** Everything someone needs to count a drawer and to check a closed one. */
export async function loadShiftDetail(shift: ShiftRow) {
  const [cash, methods, movements, saleRows] = await Promise.all([
    loadShiftCash(shift.id),
    dbQuery<MethodTotalRow[]>(
      `SELECT method, COUNT(*) AS entry_count, SUM(amount) AS amount
       FROM payment_entries WHERE shift_id = ? GROUP BY method ORDER BY amount DESC`,
      [shift.id],
    ),
    dbQuery<CashMovementRow[]>(
      `SELECT id, amount, reason, created_at FROM shift_cash_movements
       WHERE shift_id = ? ORDER BY created_at, id`,
      [shift.id],
    ),
    dbQuery<SaleTotalRow[]>(
      `SELECT COUNT(DISTINCT sale_id) AS sale_count FROM payment_entries
       WHERE shift_id = ? AND kind = 'sale'`,
      [shift.id],
    ),
  ]);

  return {
    shift,
    cash,
    payments: methods.map((row) => ({
      method: row.method,
      entry_count: Number(row.entry_count),
      amount: Number(row.amount),
    })),
    movements,
    sale_count: Number(saleRows[0]?.sale_count ?? 0),
  };
}

export async function lockOpenShift(conn: PoolConnection, shiftId: number) {
  const [rows] = await conn.query<ShiftRow[]>(
    `SELECT ${SHIFT_COLUMNS} FROM shifts s ${SHIFT_JOINS} WHERE s.id = ? FOR UPDATE OF s`,
    [shiftId],
  );
  if (!rows[0]) {
    throw new ApiError(404, "Shift not found");
  }
  if (rows[0].closed_at) {
    throw new ApiError(409, "This shift is already closed");
  }

  return rows[0];
}

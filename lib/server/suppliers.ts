import type { RowDataPacket } from "mysql2/promise";
import { z } from "zod";
import { roundMoney } from "@/lib/money";
import { dbQuery } from "@/lib/server/db";

export const supplierFieldsSchema = z.object({
  name: z.string().trim().min(2).max(191),
  phone: z.string().trim().max(40).optional().nullable(),
  address: z.string().trim().max(255).optional().nullable(),
  note: z.string().trim().max(500).optional().nullable(),
});

interface EntryRow extends RowDataPacket {
  id: string;
  kind: "receive" | "return" | "payment" | "refund";
  purchase_id: number | null;
  /** How this changed what the shop owes. */
  change_amount: string;
  method: string | null;
  reference: string | null;
  note: string | null;
  branch_name: string;
  created_by_name: string | null;
  created_at: Date;
}

const MAX_ENTRIES = 500;

/** Newest first, each with what was owed after it. */
export async function loadSupplierStatement(supplierId: string, dueNow: number) {
  const rows = await dbQuery<EntryRow[]>(
    `SELECT e.*, b.name AS branch_name, u.name AS created_by_name
     FROM (
       SELECT id, kind, purchase_id, IF(kind = 'receive', total, -total) AS change_amount,
              NULL AS method, NULL AS reference, note, branch_id, created_by, created_at, 1 AS step
       FROM purchase_receipts
       WHERE supplier_id = ?
       UNION ALL
       SELECT id, IF(amount < 0, 'refund', 'payment'), purchase_id, -amount,
              method, reference, note, branch_id, created_by, created_at, 2
       FROM supplier_payments
       WHERE supplier_id = ?
     ) e
     INNER JOIN branches b ON b.id = e.branch_id
     LEFT JOIN users u ON u.id = e.created_by
     ORDER BY e.created_at DESC, e.step DESC, e.id
     LIMIT ${MAX_ENTRIES}`,
    [supplierId, supplierId],
  );

  let due = dueNow;
  return rows.map(({ change_amount: changeText, ...row }) => {
    const change = Number(changeText);
    const entry = { ...row, change, due_after: due };
    due = roundMoney(due - change);
    return entry;
  });
}

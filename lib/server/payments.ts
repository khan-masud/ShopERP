import type { PoolConnection } from "mysql2/promise";
import { z } from "zod";
import { roundMoney } from "@/lib/money";
import { PAYMENT_METHODS, type PaymentMethod } from "@/lib/payment-methods";
import { ApiError } from "@/lib/server/errors";

export const MAX_MONEY = 99_999_999.99;

export const moneySchema = z.number().nonnegative().max(MAX_MONEY, "Amount is too large").transform(roundMoney);

export const positiveMoneySchema = z
  .number()
  .max(MAX_MONEY, "Amount is too large")
  .transform(roundMoney)
  .refine((value) => value > 0, "Amount must be greater than 0");

export const paymentMethodSchema = z.enum(PAYMENT_METHODS);

export const paymentPartSchema = z.object({
  method: paymentMethodSchema,
  amount: positiveMoneySchema,
  reference: z.string().trim().max(100).optional().nullable(),
});

export type PaymentPart = z.output<typeof paymentPartSchema>;

/**
 * Works out what is kept from the money a customer hands over. Only cash can be
 * more than the bill, because only cash can be given back as change.
 */
export function settlePayment(parts: PaymentPart[], total: number) {
  const merged = new Map<PaymentMethod, PaymentPart>();
  for (const part of parts) {
    const existing = merged.get(part.method);
    merged.set(part.method, {
      method: part.method,
      amount: roundMoney((existing?.amount ?? 0) + part.amount),
      reference: [existing?.reference, part.reference].filter(Boolean).join(", ").slice(0, 100) || null,
    });
  }

  const cash = merged.get("cash")?.amount ?? 0;
  const tendered = roundMoney([...merged.values()].reduce((sum, part) => sum + part.amount, 0));
  const nonCash = roundMoney(tendered - cash);

  if (nonCash > total) {
    throw new ApiError(422, "Only cash can be more than the bill");
  }

  const cashKept = roundMoney(Math.min(cash, total - nonCash));
  const paid = roundMoney(nonCash + cashKept);

  return {
    tendered,
    paid,
    due: roundMoney(total - paid),
    change: roundMoney(tendered - paid),
    kept: [...merged.values()]
      .map((part) => (part.method === "cash" ? { ...part, amount: cashKept } : part))
      .filter((part) => part.amount > 0),
  };
}

type PaymentEntry = {
  kind: "sale" | "due" | "refund";
  sourceId: string;
  branchId: string;
  /** The open shift of the person who takes or gives the money. */
  shiftId: number | null;
  saleId: number | null;
  customerId: string | null;
  method: PaymentMethod;
  /** Negative when money goes back to the customer. */
  amount: number;
  reference?: string | null;
  userId: string;
  /** When it happened, if that was before now. */
  at?: Date;
};

export async function recordPayment(conn: PoolConnection, entry: PaymentEntry) {
  await conn.execute(
    `INSERT INTO payment_entries (
      id, kind, source_id, branch_id, shift_id, sale_id, customer_id, method, amount, reference, created_by, created_at
    ) VALUES (UUID(), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      entry.kind,
      entry.sourceId,
      entry.branchId,
      entry.shiftId,
      entry.saleId,
      entry.customerId,
      entry.method,
      entry.amount,
      entry.reference ?? null,
      entry.userId,
      entry.at ?? new Date(),
    ],
  );
}

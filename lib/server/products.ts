import type { RowDataPacket } from "mysql2/promise";
import { z } from "zod";
import { isValidDateKey } from "@/lib/server/business-time";
import { moneySchema } from "@/lib/server/payments";

const MAX_QUANTITY = 1_000_000_000;

export const quantitySchema = z.number().int().nonnegative().max(MAX_QUANTITY, "Quantity is too large");

export const productFieldsSchema = z.object({
  name: z.string().trim().min(2).max(191),
  category: z.string().trim().min(2).max(60),
  sku: z.string().trim().max(100).optional(),
  unit: z.string().trim().min(1).max(30),
  buy_price: moneySchema,
  sell_price: moneySchema.refine((value) => value > 0, "Sell price must be greater than 0"),
  min_stock: quantitySchema,
  supplier: z.string().max(191).optional().nullable(),
  expiry_date: z
    .string()
    .trim()
    .optional()
    .nullable()
    .refine((value) => !value || isValidDateKey(value), "Use a real date as YYYY-MM-DD"),
});

export interface ProductRow extends RowDataPacket {
  id: string;
  name: string;
  category: string;
  sku: string;
  unit: string;
  /** Left out for people who may not see the shop's margin. */
  buy_price?: string;
  sell_price: string;
  stock: number;
  min_stock: number;
  supplier: string | null;
  expiry_date: string | null;
  is_active: number;
  created_at: Date;
  updated_at: Date;
}

export function withoutCost<T extends { buy_price?: string }>(row: T): Omit<T, "buy_price"> {
  const { buy_price: _hidden, ...rest } = row;
  return rest;
}

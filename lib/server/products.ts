import type { RowDataPacket } from "mysql2/promise";
import { z } from "zod";
import { hasQuantityPrecision, roundQuantity } from "@/lib/quantity";
import { isValidDateKey } from "@/lib/server/business-time";
import { moneySchema } from "@/lib/server/payments";

const MAX_QUANTITY = 100_000_000;

/** Whether parts of a unit make sense depends on the product, so that is checked later. */
const anyQuantity = z
  .number()
  .min(-MAX_QUANTITY, "Quantity is too large")
  .max(MAX_QUANTITY, "Quantity is too large")
  .refine(hasQuantityPrecision, "Use at most 3 decimals for a quantity")
  .transform(roundQuantity);

export const quantitySchema = anyQuantity.refine((value) => value >= 0, "Quantity cannot be negative");
export const positiveQuantitySchema = anyQuantity.refine(
  (value) => value > 0,
  "Quantity must be greater than 0",
);
export const quantityChangeSchema = anyQuantity.refine(
  (value) => value !== 0,
  "Quantity change cannot be zero",
);

/** Stock of the branch someone works in. It takes the branch id as its value. */
export const BRANCH_STOCK_JOIN =
  "LEFT JOIN branch_stock bs ON bs.product_id = p.id AND bs.branch_id = ?";
export const PRODUCT_COLUMNS = `
  p.id, p.name, p.category, p.sku, p.unit, p.allow_fraction, p.buy_price, p.sell_price,
  COALESCE(bs.stock, 0) AS stock, p.stock AS total_stock, p.min_stock,
  p.supplier, p.expiry_date, p.is_active, p.created_at, p.updated_at`;

export const productFieldsSchema = z.object({
  name: z.string().trim().min(2).max(191),
  category: z.string().trim().min(2).max(60),
  sku: z.string().trim().max(100).optional(),
  unit: z.string().trim().min(1).max(30),
  allow_fraction: z.boolean().optional(),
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
  allow_fraction: number;
  /** Left out for people who may not see the shop's margin. */
  buy_price?: string;
  sell_price: string;
  /** In the branch of the person who asks. */
  stock: number;
  total_stock: number;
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

import { z } from "zod";
import { isValidDateKey } from "@/lib/server/business-time";
import { positiveMoneySchema } from "@/lib/server/payments";

export const EXPENSE_CATEGORIES = [
  "Rent",
  "Electricity",
  "Salary",
  "Purchase",
  "Transport",
  "Other",
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const expenseSchema = z.object({
  title: z.string().trim().min(2).max(191),
  amount: positiveMoneySchema,
  category: z.enum(EXPENSE_CATEGORIES),
  note: z.string().max(255).optional().nullable(),
  expense_date: z.string().trim().refine(isValidDateKey, "Use a real date as YYYY-MM-DD"),
});

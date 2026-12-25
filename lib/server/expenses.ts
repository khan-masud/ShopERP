import { z } from "zod";
import { EXPENSE_CATEGORIES } from "@/lib/expense-categories";
import { isValidDateKey } from "@/lib/server/business-time";
import { positiveMoneySchema } from "@/lib/server/payments";

export { EXPENSE_CATEGORIES, type ExpenseCategory } from "@/lib/expense-categories";

export const expenseSchema = z.object({
  title: z.string().trim().min(2).max(191),
  amount: positiveMoneySchema,
  category: z.enum(EXPENSE_CATEGORIES),
  note: z.string().max(255).optional().nullable(),
  expense_date: z.string().trim().refine(isValidDateKey, "Use a real date as YYYY-MM-DD"),
});

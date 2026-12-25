export const EXPENSE_CATEGORIES = [
  "Rent",
  "Electricity",
  "Salary",
  "Purchase",
  "Transport",
  "Other",
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

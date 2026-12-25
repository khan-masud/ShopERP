import type { Metadata } from "next";
import { guardModulePage } from "@/lib/server/page-guards";

export const metadata: Metadata = { title: "Expenses" };

export default async function ExpensesLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await guardModulePage("expenses", "view");
  return children;
}

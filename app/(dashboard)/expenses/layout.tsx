import { titled } from "@/lib/server/language";
import { guardModulePage } from "@/lib/server/page-guards";

export const generateMetadata = titled("Expenses");

export default async function ExpensesLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await guardModulePage("expenses", "view");
  return children;
}

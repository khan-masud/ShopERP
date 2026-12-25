import { titled } from "@/lib/server/language";
import { guardModulePage } from "@/lib/server/page-guards";

export const generateMetadata = titled("Reports");

export default async function ReportsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await guardModulePage("reports", "view");
  return children;
}

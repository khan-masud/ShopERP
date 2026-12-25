import { titled } from "@/lib/server/language";
import { guardModulePage } from "@/lib/server/page-guards";

export const generateMetadata = titled("Stock");

export default async function StockLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await guardModulePage("stock", "view");
  return children;
}

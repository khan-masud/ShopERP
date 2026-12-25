import type { Metadata } from "next";
import { guardModulePage } from "@/lib/server/page-guards";

export const metadata: Metadata = { title: "Stock" };

export default async function StockLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await guardModulePage("stock", "view");
  return children;
}

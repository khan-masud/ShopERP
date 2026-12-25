import type { Metadata } from "next";
import { guardModulePage } from "@/lib/server/page-guards";

export const metadata: Metadata = { title: "Products" };

export default async function ProductsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await guardModulePage("products", "view");
  return children;
}

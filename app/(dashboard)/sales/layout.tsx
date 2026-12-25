import type { Metadata } from "next";
import { guardModulePage } from "@/lib/server/page-guards";

export const metadata: Metadata = { title: "Sales" };

export default async function SalesLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await guardModulePage("sales", "view");
  return children;
}

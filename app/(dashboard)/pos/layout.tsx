import type { Metadata } from "next";
import { guardModulePage } from "@/lib/server/page-guards";

export const metadata: Metadata = { title: "Point of Sale" };

export default async function POSLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await guardModulePage("sales", "add");
  return children;
}

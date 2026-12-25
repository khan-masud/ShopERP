import type { Metadata } from "next";
import { guardModulePage } from "@/lib/server/page-guards";

export const metadata: Metadata = { title: "Reports" };

export default async function ReportsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await guardModulePage("reports", "view");
  return children;
}

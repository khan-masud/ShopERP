import type { Metadata } from "next";
import { guardModulePage } from "@/lib/server/page-guards";

export const metadata: Metadata = { title: "Audit" };

export default async function AuditLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await guardModulePage("audit", "view");
  return children;
}

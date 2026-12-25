import type { Metadata } from "next";
import { guardModulePage } from "@/lib/server/page-guards";

export const metadata: Metadata = { title: "Analytics" };

export default async function AnalyticsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await guardModulePage("analytics", "view");
  return children;
}

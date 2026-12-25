import type { Metadata } from "next";
import { guardAdminPage } from "@/lib/server/page-guards";

export const metadata: Metadata = { title: "Staff Summary" };

export default async function StaffSummaryLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await guardAdminPage();
  return children;
}

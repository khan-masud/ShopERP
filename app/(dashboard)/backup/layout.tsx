import type { Metadata } from "next";
import { guardAdminPage } from "@/lib/server/page-guards";

export const metadata: Metadata = { title: "Backup" };

export default async function BackupLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await guardAdminPage();
  return <>{children}</>;
}

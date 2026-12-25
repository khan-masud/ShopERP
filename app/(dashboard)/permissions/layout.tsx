import type { Metadata } from "next";
import { guardAdminPage } from "@/lib/server/page-guards";

export const metadata: Metadata = { title: "Permissions" };

export default async function PermissionsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await guardAdminPage();
  return children;
}

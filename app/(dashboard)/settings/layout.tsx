import type { Metadata } from "next";
import { guardAdminPage } from "@/lib/server/page-guards";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await guardAdminPage();
  return children;
}
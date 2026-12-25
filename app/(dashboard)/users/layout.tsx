import type { Metadata } from "next";
import { guardModulePage } from "@/lib/server/page-guards";

export const metadata: Metadata = { title: "Staff" };

export default async function UsersLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await guardModulePage("users", "view");
  return children;
}

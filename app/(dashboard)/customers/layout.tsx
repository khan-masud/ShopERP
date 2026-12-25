import type { Metadata } from "next";
import { guardModulePage } from "@/lib/server/page-guards";

export const metadata: Metadata = { title: "Customers" };

export default async function CustomersLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await guardModulePage("customers", "view");
  return children;
}

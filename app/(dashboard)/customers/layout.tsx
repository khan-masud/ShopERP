import { titled } from "@/lib/server/language";
import { guardModulePage } from "@/lib/server/page-guards";

export const generateMetadata = titled("Customers");

export default async function CustomersLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await guardModulePage("customers", "view");
  return children;
}

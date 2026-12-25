import { titled } from "@/lib/server/language";
import { guardModulePage } from "@/lib/server/page-guards";

export const generateMetadata = titled("Point of Sale");

export default async function POSLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await guardModulePage("sales", "add");
  return children;
}

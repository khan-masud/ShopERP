import { titled } from "@/lib/server/language";
import { guardModulePage } from "@/lib/server/page-guards";

export const generateMetadata = titled("Products");

export default async function ProductsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await guardModulePage("products", "view");
  return children;
}

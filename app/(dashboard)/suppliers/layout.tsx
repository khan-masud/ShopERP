import { titled } from "@/lib/server/language";
import { guardModulePage } from "@/lib/server/page-guards";

export const generateMetadata = titled("Suppliers");

export default async function SuppliersLayout({ children }: { children: React.ReactNode }) {
  await guardModulePage("suppliers", "view");
  return children;
}

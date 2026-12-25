import { titled } from "@/lib/server/language";
import { guardModulePage } from "@/lib/server/page-guards";

export const generateMetadata = titled("Purchases");

export default async function PurchasesLayout({ children }: { children: React.ReactNode }) {
  await guardModulePage("suppliers", "view");
  return children;
}

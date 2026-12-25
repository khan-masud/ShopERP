import { titled } from "@/lib/server/language";
import { guardModulePage } from "@/lib/server/page-guards";

export const generateMetadata = titled("Sales");

export default async function SalesLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await guardModulePage("sales", "view");
  return children;
}

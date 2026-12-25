import { titled } from "@/lib/server/language";
import { guardModulePage } from "@/lib/server/page-guards";

export const generateMetadata = titled("Audit");

export default async function AuditLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await guardModulePage("audit", "view");
  return children;
}

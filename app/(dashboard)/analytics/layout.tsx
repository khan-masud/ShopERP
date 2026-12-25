import { titled } from "@/lib/server/language";
import { guardModulePage } from "@/lib/server/page-guards";

export const generateMetadata = titled("Analytics");

export default async function AnalyticsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await guardModulePage("analytics", "view");
  return children;
}

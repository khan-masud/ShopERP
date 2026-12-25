import { titled } from "@/lib/server/language";
import { guardAdminPage } from "@/lib/server/page-guards";

export const generateMetadata = titled("Staff Summary");

export default async function StaffSummaryLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await guardAdminPage();
  return children;
}

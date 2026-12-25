import { titled } from "@/lib/server/language";
import { guardAdminPage } from "@/lib/server/page-guards";

export const generateMetadata = titled("Backup");

export default async function BackupLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await guardAdminPage();
  return <>{children}</>;
}

import { titled } from "@/lib/server/language";
import { guardAdminPage } from "@/lib/server/page-guards";

export const generateMetadata = titled("Permissions");

export default async function PermissionsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await guardAdminPage();
  return children;
}

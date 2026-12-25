import { titled } from "@/lib/server/language";
import { guardAdminPage } from "@/lib/server/page-guards";

export const generateMetadata = titled("Settings");

export default async function SettingsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await guardAdminPage();
  return children;
}
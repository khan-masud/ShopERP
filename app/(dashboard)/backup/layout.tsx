import { guardModulePage } from "@/lib/server/page-guards";

export default async function BackupLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await guardModulePage("backup", "view");
  return <>{children}</>;
}

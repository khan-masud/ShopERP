import { titled } from "@/lib/server/language";
import { guardModulePage } from "@/lib/server/page-guards";

export const generateMetadata = titled("Staff");

export default async function UsersLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await guardModulePage("users", "view");
  return children;
}

import { titled } from "@/lib/server/language";
import { guardAdminPage } from "@/lib/server/page-guards";

export const generateMetadata = titled("Branches");

export default async function BranchesLayout({ children }: { children: React.ReactNode }) {
  await guardAdminPage();
  return children;
}

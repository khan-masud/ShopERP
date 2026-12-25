import { titled } from "@/lib/server/language";
import { guardModulePage } from "@/lib/server/page-guards";

export const generateMetadata = titled("Shifts");

export default async function ShiftsLayout({ children }: { children: React.ReactNode }) {
  await guardModulePage("shifts", "view");
  return children;
}

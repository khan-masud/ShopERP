import Link from "next/link";
import { getT, titled } from "@/lib/server/language";
import { SignOutButton } from "@/components/layout/SignOutButton";
import { getSiteBranding } from "@/lib/server/site-settings";

export const generateMetadata = titled("Maintenance");

export default async function MaintenancePage() {
  const t = await getT();
  const { site_name: siteName } = await getSiteBranding();

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
      <div className="max-w-sm space-y-4 text-center">
        <h1 className="text-lg font-semibold text-slate-900">{t("{siteName} is in maintenance", { siteName })}</h1>
        <p className="text-sm text-slate-600">
          {t("An admin has paused the shop system. Ask them when it will be open again.")}
        </p>
        <div className="flex items-center justify-center gap-4">
          <Link href="/dashboard" prefetch={false} className="text-sm font-medium text-blue-700 hover:underline">
            {t("Try again")}
          </Link>
          <SignOutButton />
        </div>
      </div>
    </main>
  );
}

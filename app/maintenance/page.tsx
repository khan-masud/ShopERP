import type { Metadata } from "next";
import Link from "next/link";
import { SignOutButton } from "@/components/layout/SignOutButton";
import { getSiteBranding } from "@/lib/server/site-settings";

export const metadata: Metadata = { title: "Maintenance" };

export default async function MaintenancePage() {
  const { site_name: siteName } = await getSiteBranding();

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
      <div className="max-w-sm space-y-4 text-center">
        <h1 className="text-lg font-semibold text-slate-900">{siteName} is in maintenance</h1>
        <p className="text-sm text-slate-600">
          An admin has paused the shop system. Ask them when it will be open again.
        </p>
        <div className="flex items-center justify-center gap-4">
          <Link href="/dashboard" prefetch={false} className="text-sm font-medium text-blue-700 hover:underline">
            Try again
          </Link>
          <SignOutButton />
        </div>
      </div>
    </main>
  );
}

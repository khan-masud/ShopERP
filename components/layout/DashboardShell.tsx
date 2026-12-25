"use client";

import { useT } from "@/components/providers/LanguageProvider";
import { AppVersion } from "@/components/common/AppVersion";
import { Sidebar } from "@/components/layout/Sidebar";
import { Topbar } from "@/components/layout/Topbar";
import { SessionProvider } from "@/components/providers/SessionProvider";
import type { AppUser } from "@/types/auth";
import type { UserPermissionMap } from "@/lib/server/permissions";
import type { SiteBranding } from "@/lib/server/site-settings";

export function DashboardShell({
  user,
  permissionMap,
  branding,
  children,
}: {
  user: AppUser;
  permissionMap: UserPermissionMap;
  branding: SiteBranding;
  children: React.ReactNode;
}) {
  const t = useT();

  return (
    <SessionProvider user={user} permissionMap={permissionMap}>
      <div className="min-h-screen bg-slate-50">
        <Sidebar user={user} permissionMap={permissionMap} branding={branding} />
        <div className="flex min-h-screen flex-col pb-16 lg:pb-0 lg:pl-60">
          <Topbar user={user} branding={branding} />
          <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
          <footer className="border-t border-slate-200/80 bg-white px-6 py-3 text-right text-xs text-slate-500">
            ShopERP <AppVersion /> {t("• Developed by")}{" "}
            <a
              href="https://facebook.com/abdullahalmasud.khan.1"
              target="_blank"
              rel="noreferrer"
              className="font-medium text-slate-700 hover:text-blue-600 hover:underline"
            >
              Abdullah Al Masud
            </a>
          </footer>
        </div>
      </div>
    </SessionProvider>
  );
}


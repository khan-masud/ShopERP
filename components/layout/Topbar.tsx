"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { ShoppingCart, UserCheck } from "lucide-react";
import { ChangePassword } from "@/components/layout/ChangePassword";
import { SignOutButton } from "@/components/layout/SignOutButton";
import { Button } from "@/components/ui/Button";
import type { AppUser } from "@/types/auth";
import type { SiteBranding } from "@/lib/server/site-settings";

const routeTitleMap: Record<string, string> = {
  "/dashboard": "Overview Dashboard",
  "/pos": "Point of Sale (POS)",
  "/products": "Product Inventory",
  "/stock": "Stock Movement Ledger",
  "/customers": "Customers & Dues",
  "/sales": "Sales & Invoice Records",
  "/reports": "Financial Reports & Exports",
  "/analytics": "Business Analytics",
  "/expenses": "Expense Management",
  "/audit": "Security Audit Trail",
  "/settings": "Shop & System Settings",
  "/users": "Staff Accounts & Access",
  "/staff-summary": "Staff Performance Summary",
  "/permissions": "Role Permission Matrix",
  "/backup": "Database Backup & Restore",
};

export function Topbar({
  user,
  branding,
  canSell,
}: {
  user: AppUser;
  branding: SiteBranding;
  canSell: boolean;
}) {
  const pathname = usePathname();
  const [isChangingPassword, setIsChangingPassword] = useState(false);

  const matchedKey = Object.keys(routeTitleMap).find(
    (key) => pathname === key || pathname.startsWith(`${key}/`),
  );
  const pageTitle = matchedKey ? routeTitleMap[matchedKey] : branding.short_name;

  return (
    <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/95 backdrop-blur-md">
      <div className="flex h-16 items-center justify-between gap-4 px-4 lg:px-6">
        {/* Left Title / Breadcrumb */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2">
            <h1 className="text-sm font-semibold tracking-tight text-slate-900">{pageTitle}</h1>
          </div>
        </div>

        {/* Right Actions */}
        <div className="flex items-center gap-2.5">
          {canSell && pathname !== "/pos" ? (
            <Link href="/pos">
              <Button
                variant="primary"
                size="sm"
                className="bg-blue-600 font-semibold text-white shadow-xs hover:bg-blue-500"
              >
                <ShoppingCart size={14} />
                <span className="hidden sm:inline">New Sale</span>
              </Button>
            </Link>
          ) : null}

          {/* User Session Pill */}
          <button
            type="button"
            onClick={() => setIsChangingPassword(true)}
            title="Change password"
            aria-label={`${user.name}: change password`}
            className="flex items-center gap-2 rounded-lg border border-slate-200/80 bg-slate-50/80 px-2.5 py-1.5 text-left hover:bg-slate-100"
          >
            <div className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-600/10 text-blue-700">
              <UserCheck size={13} />
            </div>
            <div className="hidden leading-tight sm:block">
              <p className="text-xs font-semibold text-slate-900">{user.name}</p>
              <p className="text-[10px] uppercase tracking-wide text-slate-500">{user.role}</p>
            </div>
          </button>

          <SignOutButton />
        </div>
      </div>
      <ChangePassword isOpen={isChangingPassword} onClose={() => setIsChangingPassword(false)} />
    </header>
  );
}


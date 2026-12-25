"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  BarChart3,
  Boxes,
  ClipboardList,
  FileClock,
  HandCoins,
  LayoutDashboard,
  LineChart,
  Menu,
  ReceiptText,
  Settings,
  Settings2,
  Shield,
  ShoppingCart,
  Store,
  Users,
  Users2,
  HardDriveDownload,
  Building2,
  PackagePlus,
  Truck,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { clsx } from "clsx";
import { useT } from "@/components/providers/LanguageProvider";
import { SlideOver } from "@/components/ui/SlideOver";
import type { AppUser } from "@/types/auth";
import type { SiteBranding } from "@/lib/server/site-settings";
import { AppVersion } from "@/components/common/AppVersion";

type PermissionFlags = {
  can_view: boolean;
  can_add: boolean;
  can_edit: boolean;
  can_delete: boolean;
};

type PermissionMap = Record<string, PermissionFlags>;
type RequiredAction = "view" | "add" | "edit" | "delete";

type MenuItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  moduleKey: string;
  requiredAction?: RequiredAction;
};

type NavGroup = {
  title: string;
  items: MenuItem[];
};

function hasPermission(permissionMap: PermissionMap, moduleKey: string, action: RequiredAction) {
  const modulePermission = permissionMap[moduleKey];
  if (!modulePermission) return false;

  if (action === "view") return modulePermission.can_view;
  if (action === "add") return modulePermission.can_add;
  if (action === "edit") return modulePermission.can_edit;
  return modulePermission.can_delete;
}

const bottomNav: MenuItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, moduleKey: "dashboard", requiredAction: "view" },
  { href: "/pos", label: "POS", icon: ShoppingCart, moduleKey: "sales", requiredAction: "add" },
  { href: "/products", label: "Products", icon: Boxes, moduleKey: "products", requiredAction: "view" },
  { href: "/sales", label: "Sales", icon: ReceiptText, moduleKey: "sales", requiredAction: "view" },
];

function NavLinks({
  groups,
  pathname,
  light = false,
  onNavigate,
}: {
  groups: NavGroup[];
  pathname: string;
  /** For a white background. */
  light?: boolean;
  onNavigate?: () => void;
}) {
  const t = useT();
  return groups.map((group) => (
    <div key={group.title} className="mb-5 space-y-1">
      <p className="px-3 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
        {t(group.title)}
      </p>
      <div className="mt-1 space-y-0.5">
        {group.items.map((item) => {
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          const Icon = item.icon;

          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={clsx(
                "group flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition-all duration-150",
                active
                  ? "bg-blue-600 text-white shadow-xs"
                  : light
                    ? "text-slate-700 hover:bg-slate-100"
                    : "text-slate-400 hover:bg-slate-800/60 hover:text-slate-100",
              )}
            >
              <Icon size={16} className="shrink-0" />
              <span>{t(item.label)}</span>
            </Link>
          );
        })}
      </div>
    </div>
  ));
}

export function Sidebar({
  user,
  permissionMap,
  branding,
}: {
  user: AppUser;
  permissionMap: PermissionMap;
  branding: SiteBranding;
}) {
  const t = useT();
  const pathname = usePathname();
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  const navGroups: NavGroup[] = [
    {
      title: "Store Operations",
      items: [
        { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, moduleKey: "dashboard", requiredAction: "view" },
        { href: "/pos", label: "New Sale", icon: ShoppingCart, moduleKey: "sales", requiredAction: "add" },
        { href: "/sales", label: "Sales History", icon: FileClock, moduleKey: "sales", requiredAction: "view" },
        { href: "/shifts", label: "Shifts & Cash", icon: Wallet, moduleKey: "shifts", requiredAction: "view" },
      ],
    },
    {
      title: "Inventory & Stock",
      items: [
        { href: "/products", label: "Products", icon: Boxes, moduleKey: "products", requiredAction: "view" },
        { href: "/stock", label: "Inventory", icon: ClipboardList, moduleKey: "stock", requiredAction: "view" },
        { href: "/purchases", label: "Purchases", icon: PackagePlus, moduleKey: "suppliers", requiredAction: "view" },
      ],
    },
    {
      title: "Ledger & Finance",
      items: [
        { href: "/customers", label: "Customers & Dues", icon: Users, moduleKey: "customers", requiredAction: "view" },
        { href: "/suppliers", label: "Suppliers & Dues", icon: Truck, moduleKey: "suppliers", requiredAction: "view" },
        { href: "/expenses", label: "Expenses", icon: HandCoins, moduleKey: "expenses", requiredAction: "view" },
      ],
    },
    {
      title: "Intelligence",
      items: [
        { href: "/reports", label: "Reports", icon: BarChart3, moduleKey: "reports", requiredAction: "view" },
        { href: "/analytics", label: "Analytics", icon: LineChart, moduleKey: "analytics", requiredAction: "view" },
        { href: "/audit", label: "Audit Logs", icon: Shield, moduleKey: "audit", requiredAction: "view" },
      ],
    },
  ];

  const adminGroup: NavGroup = {
    title: "Administration",
    items: [
      { href: "/settings", label: "Shop Settings", icon: Settings, moduleKey: "shop_settings", requiredAction: "view" },
      { href: "/branches", label: "Branches", icon: Building2, moduleKey: "branches", requiredAction: "view" },
      { href: "/users", label: "Staff Accounts", icon: Users2, moduleKey: "users", requiredAction: "view" },
      { href: "/staff-summary", label: "Staff Performance", icon: BarChart3, moduleKey: "staff_summary", requiredAction: "view" },
      { href: "/permissions", label: "Role Permissions", icon: Settings2, moduleKey: "permissions", requiredAction: "view" },
      { href: "/backup", label: "Backup & Restore", icon: HardDriveDownload, moduleKey: "backup", requiredAction: "view" },
    ],
  };

  const isVisible = (item: MenuItem) =>
    user.role === "admin" ||
    hasPermission(permissionMap, item.moduleKey, item.requiredAction ?? "view");
  const visibleGroups = [...navGroups, adminGroup]
    .map((group) => ({ ...group, items: group.items.filter(isVisible) }))
    .filter((group) => group.items.length > 0);
  const visibleBottomItems = bottomNav.filter(isVisible);

  return (
    <>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-slate-800 bg-[#090d16] text-slate-200 lg:flex">
        {/* Brand Header */}
        <div className="flex h-16 items-center gap-3 border-b border-slate-800/80 px-5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 font-bold text-white shadow-xs">
            <Store size={16} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold tracking-tight text-white">
              {branding.short_name}
            </p>
            <div className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <p className="text-[10px] font-mono text-slate-400">
                <AppVersion />
              </p>
            </div>
          </div>
        </div>

        {/* Navigation List */}
        <div className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          <NavLinks groups={visibleGroups} pathname={pathname} />
        </div>

        {/* User Footer Panel */}
        <div className="border-t border-slate-800/80 p-3 bg-slate-950/60">
          <div className="flex items-center gap-2.5 rounded-lg border border-slate-800/80 bg-slate-900/50 p-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-800 text-xs font-semibold text-slate-200">
              {user.name.slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium text-slate-200">{user.name}</p>
              <p className="text-[10px] text-slate-500 uppercase tracking-wide">{t(user.role === "admin" ? "Admin" : "Staff")}</p>
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile Bottom Navigation */}
      <nav className="fixed inset-x-0 bottom-0 z-30 flex border-t border-slate-200 bg-white/95 backdrop-blur-md shadow-lg lg:hidden">
        {visibleBottomItems.map((item) => {
          const active = pathname === item.href || (item.href !== "/dashboard" && pathname.startsWith(`${item.href}/`));
          const Icon = item.icon;

          return (
            <Link
              key={item.href}
              href={item.href}
              className={clsx(
                "flex flex-1 flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-medium transition-colors",
                active ? "text-blue-600" : "text-slate-500 hover:text-slate-800",
              )}
            >
              <Icon size={18} />
              <span>{t(item.label)}</span>
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setIsMenuOpen(true)}
          className="flex flex-1 flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-medium text-slate-500 hover:text-slate-800"
        >
          <Menu size={18} />
          <span>{t("More")}</span>
        </button>
      </nav>

      <SlideOver isOpen={isMenuOpen} onClose={() => setIsMenuOpen(false)} title={t("Menu")}>
        <NavLinks
          groups={visibleGroups}
          pathname={pathname}
          light
          onNavigate={() => setIsMenuOpen(false)}
        />
      </SlideOver>
    </>
  );
}


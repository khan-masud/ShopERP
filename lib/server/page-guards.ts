import { redirect } from "next/navigation";
import type { ModuleKey, PermissionAction } from "@/lib/server/constants";
import { getUserPermissionMap, hasPermission } from "@/lib/server/permissions";
import { requireUserForPage, type SessionUser } from "@/lib/server/require-user";

const LANDING_PAGES: Array<{ path: string; moduleKey: ModuleKey; action: "can_view" | "can_add" }> = [
  { path: "/dashboard", moduleKey: "dashboard", action: "can_view" },
  { path: "/pos", moduleKey: "sales", action: "can_add" },
  { path: "/sales", moduleKey: "sales", action: "can_view" },
  { path: "/products", moduleKey: "products", action: "can_view" },
  { path: "/stock", moduleKey: "stock", action: "can_view" },
  { path: "/customers", moduleKey: "customers", action: "can_view" },
  { path: "/suppliers", moduleKey: "suppliers", action: "can_view" },
  { path: "/shifts", moduleKey: "shifts", action: "can_view" },
  { path: "/expenses", moduleKey: "expenses", action: "can_view" },
  { path: "/reports", moduleKey: "reports", action: "can_view" },
  { path: "/analytics", moduleKey: "analytics", action: "can_view" },
  { path: "/audit", moduleKey: "audit", action: "can_view" },
];

/** Sends people to the first page they may open, which is not always the dashboard. */
async function redirectToAllowedPage(user: SessionUser): Promise<never> {
  const permissions = await getUserPermissionMap(user);
  const landing = LANDING_PAGES.find((page) => permissions[page.moduleKey][page.action]);
  redirect(landing?.path ?? "/no-access");
}

export async function guardModulePage(moduleKey: ModuleKey, action: PermissionAction = "view") {
  const user = await requireUserForPage();

  if (!(await hasPermission(user, moduleKey, action))) {
    await redirectToAllowedPage(user);
  }

  return user;
}

export async function guardAdminPage() {
  const user = await requireUserForPage();

  if (user.role !== "admin") {
    await redirectToAllowedPage(user);
  }

  return user;
}

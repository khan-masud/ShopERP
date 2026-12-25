"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Save } from "lucide-react";
import toast from "react-hot-toast";
import { useT } from "@/components/providers/LanguageProvider";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import type { ModuleKey } from "@/lib/server/constants";

type PermissionItem = {
  module_key: ModuleKey;
  can_view: boolean;
  can_add: boolean;
  can_edit: boolean;
  can_delete: boolean;
};

type ModuleActionSupport = {
  can_view: boolean;
  can_add: boolean;
  can_edit: boolean;
  can_delete: boolean;
};

type ActionField = "can_view" | "can_add" | "can_edit" | "can_delete";
type ActionSupportMap = Record<ModuleKey, ModuleActionSupport>;

type PermissionsResponse = {
  role: "staff";
  modules: ModuleKey[];
  action_support: ActionSupportMap;
  permissions: PermissionItem[];
  default_permissions: PermissionItem[];
};

type ApiSuccess<T> = {
  success: true;
  data: T;
};

type ApiErrorPayload = {
  success: false;
  message?: string;
};

const moduleLabelMap: Record<ModuleKey, string> = {
  dashboard: "Executive Dashboard",
  products: "Product Catalog",
  customers: "Customer CRM",
  sales: "Sales & Invoicing",
  reports: "Reports & Financials",
  analytics: "Business Analytics",
  expenses: "Expense Ledger",
  audit: "Security Audit Logs",
  stock: "Inventory & Stock",
  suppliers: "Suppliers & Purchases",
  shifts: "Shifts & Cash",
  users: "Staff User Management",
  permissions: "Permission Matrix",
  backup: "Backup & Restore",
};

async function fetchPermissions() {
  const res = await fetch("/api/permissions", { cache: "no-store" });
  const payload = (await res.json()) as ApiSuccess<PermissionsResponse> | ApiErrorPayload;
  if (!res.ok || !payload.success) throw new Error((payload as ApiErrorPayload).message ?? "Failed to load permissions");
  return payload.data;
}

export default function PermissionsPage() {
  const t = useT();
  const queryClient = useQueryClient();
  const { data, isLoading, isError } = useQuery({
    queryKey: ["permissions-matrix"],
    queryFn: fetchPermissions,
  });

  const originalPermissions = useMemo(() => data?.permissions ?? [], [data]);

  const [draftPermissions, setDraftPermissions] = useState<PermissionItem[] | null>(null);
  const permissions = draftPermissions ?? originalPermissions;

  const hasChanges = useMemo(() => {
    return JSON.stringify(permissions) !== JSON.stringify(originalPermissions);
  }, [permissions, originalPermissions]);

  function isActionSupported(moduleKey: ModuleKey, field: ActionField) {
    return data?.action_support[moduleKey]?.[field] ?? false;
  }

  function setField(moduleKey: ModuleKey, field: ActionField, value: boolean) {
    setDraftPermissions((prev) => {
      const base = prev ?? originalPermissions;
      return base.map((item) => {
        if (item.module_key !== moduleKey) return item;
        const nextItem = { ...item, [field]: value };
        if (field === "can_view" && !value) {
          nextItem.can_add = false;
          nextItem.can_edit = false;
          nextItem.can_delete = false;
        }
        return nextItem;
      });
    });
  }

  function setColumn(field: ActionField, value: boolean) {
    setDraftPermissions((prev) => {
      const base = prev ?? originalPermissions;
      return base.map((item) => {
        if (!isActionSupported(item.module_key, field)) return item;
        const nextItem = { ...item, [field]: value };
        if (field === "can_view" && !value) {
          nextItem.can_add = false;
          nextItem.can_edit = false;
          nextItem.can_delete = false;
        }
        return nextItem;
      });
    });
  }

  function resetToDefault() {
    setDraftPermissions(data?.default_permissions ?? null);
  }

  const saveMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/permissions", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ permissions }),
      });
      const payload = (await res.json()) as ApiSuccess<PermissionsResponse> | ApiErrorPayload;
      if (!res.ok || !payload.success) throw new Error((payload as ApiErrorPayload).message ?? "Failed to save permissions");
    },
    onSuccess: async () => {
      toast.success(t("Staff permissions saved"));
      setDraftPermissions(null);
      await queryClient.invalidateQueries({ queryKey: ["permissions-matrix"] });
    },
    onError: (error: Error) => toast.error(t(error.message)),
  });

  return (
    <div className="space-y-6">
      {isLoading ? (
        <Card className="p-8 text-center text-xs text-slate-400">{t("Loading access rules...")}</Card>
      ) : isError ? (
        <Card className="p-8 text-center text-xs text-rose-600">
          {t("Failed to load permissions. Requires Administrator privileges.")}
        </Card>
      ) : (
        <Card className="overflow-hidden">
          {/* Quick Bulk Column Actions & Header Controls */}
          <div className="border-b border-slate-100 p-3 bg-slate-50/50 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-700 mr-1">{t("Quick Column Grant:")}</span>
              <button
                type="button"
                onClick={() => setColumn("can_view", true)}
                className="rounded-md bg-white border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 shadow-2xs"
              >
                {t("+ Grant All View")}
              </button>
              <button
                type="button"
                onClick={() => setColumn("can_add", true)}
                className="rounded-md bg-white border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 shadow-2xs"
              >
                {t("+ Grant All Add")}
              </button>
              <button
                type="button"
                onClick={() => setColumn("can_edit", true)}
                className="rounded-md bg-white border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 shadow-2xs"
              >
                {t("+ Grant All Edit")}
              </button>
              <button
                type="button"
                onClick={() => setColumn("can_delete", true)}
                className="rounded-md bg-white border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 shadow-2xs"
              >
                {t("+ Grant All Delete")}
              </button>
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={resetToDefault}
                disabled={saveMutation.isPending}
                className="border-slate-200 bg-white shadow-2xs text-xs font-medium"
              >
                {t("Load Safe Defaults")}
              </Button>
              <Button
                onClick={() => saveMutation.mutate()}
                disabled={!hasChanges || saveMutation.isPending}
                isLoading={saveMutation.isPending}
                size="sm"
                className="bg-primary hover:bg-primary-hover text-white font-semibold shadow-xs"
              >
                <Save size={13} />
                {t("Save Changes")}
              </Button>
            </div>
          </div>

          {/* Matrix Table */}
          <div className="overflow-x-auto">
            <table className="min-w-full text-xs">
              <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-100">
                <tr>
                  <th className="p-3.5 text-left">{t("Module / Feature Scope")}</th>
                  <th className="p-3.5 text-center">{t("View / Read")}</th>
                  <th className="p-3.5 text-center">{t("Create / Add")}</th>
                  <th className="p-3.5 text-center">{t("Update / Edit")}</th>
                  <th className="p-3.5 text-center">{t("Delete / Revoke")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {permissions.filter((item) => isActionSupported(item.module_key, "can_view")).map((item) => (
                  <tr key={item.module_key} className="hover:bg-slate-50/50 transition-colors">
                    <td className="p-3.5 font-semibold text-slate-900">
                      {t(moduleLabelMap[item.module_key])}
                    </td>

                    <td className="p-3.5 text-center">
                      {isActionSupported(item.module_key, "can_view") ? (
                        <input
                          type="checkbox"
                          checked={item.can_view}
                          onChange={(e) => setField(item.module_key, "can_view", e.target.checked)}
                          className="h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                        />
                      ) : (
                        <span className="text-[10px] font-mono text-slate-300">&mdash;</span>
                      )}
                    </td>

                    <td className="p-3.5 text-center">
                      {isActionSupported(item.module_key, "can_add") ? (
                        <input
                          type="checkbox"
                          checked={item.can_add}
                          onChange={(e) => setField(item.module_key, "can_add", e.target.checked)}
                          className="h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                        />
                      ) : (
                        <span className="text-[10px] font-mono text-slate-300">&mdash;</span>
                      )}
                    </td>

                    <td className="p-3.5 text-center">
                      {isActionSupported(item.module_key, "can_edit") ? (
                        <input
                          type="checkbox"
                          checked={item.can_edit}
                          onChange={(e) => setField(item.module_key, "can_edit", e.target.checked)}
                          className="h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                        />
                      ) : (
                        <span className="text-[10px] font-mono text-slate-300">&mdash;</span>
                      )}
                    </td>

                    <td className="p-3.5 text-center">
                      {isActionSupported(item.module_key, "can_delete") ? (
                        <input
                          type="checkbox"
                          checked={item.can_delete}
                          onChange={(e) => setField(item.module_key, "can_delete", e.target.checked)}
                          className="h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                        />
                      ) : (
                        <span className="text-[10px] font-mono text-slate-300">&mdash;</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}

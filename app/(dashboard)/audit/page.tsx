"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Search,
  ShieldAlert,
  User,
} from "lucide-react";
import { useT } from "@/components/providers/LanguageProvider";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { StatCard } from "@/components/ui/StatCard";
import { formatDateTime } from "@/lib/utils";

type AuditLogItem = {
  id: string;
  action: string;
  table_name: string | null;
  record_id: string | null;
  detail: string;
  user_name: string | null;
  user_email: string | null;
  ip_address: string | null;
  created_at: string;
};

type AuditResponse = {
  logs: AuditLogItem[];
  total_count: number;
  page: number;
  page_size: number;
  total_pages: number;
  filter_options: {
    actions: string[];
    tables: string[];
    user_names: string[];
  };
};

type ApiSuccess<T> = {
  success: true;
  data: T;
};

type ApiErrorPayload = {
  success: false;
  message?: string;
};

async function fetchAuditLogs(filters: {
  search: string;
  action: string;
  table: string;
  userName: string;
  fromDate: string;
  toDate: string;
  page: number;
  pageSize: number;
}) {
  const params = new URLSearchParams();

  if (filters.search.trim()) params.set("q", filters.search.trim());
  if (filters.action.trim()) params.set("action", filters.action.trim());
  if (filters.table.trim()) params.set("table", filters.table.trim());
  if (filters.userName.trim()) params.set("userName", filters.userName.trim());
  if (filters.fromDate) params.set("from", filters.fromDate);
  if (filters.toDate) params.set("to", filters.toDate);

  params.set("page", String(filters.page));
  params.set("pageSize", String(filters.pageSize));

  const query = params.toString();
  const res = await fetch(query ? `/api/audit?${query}` : "/api/audit", {
    cache: "no-store",
  });

  const payload = (await res.json()) as ApiSuccess<AuditResponse> | ApiErrorPayload;
  if (!res.ok || !payload.success) {
    throw new Error((payload as ApiErrorPayload).message ?? "Failed to load audit logs");
  }
  return payload.data;
}

function toApiDateInput(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return "";
  const match = trimmed.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (!match) return "";
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const candidate = new Date(Date.UTC(year, month - 1, day));
  if (
    candidate.getUTCFullYear() !== year ||
    candidate.getUTCMonth() + 1 !== month ||
    candidate.getUTCDate() !== day
  ) {
    return "";
  }
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function getActionBadgeVariant(action: string): "default" | "success" | "warning" | "danger" | "purple" | "slate" {
  const act = action.toUpperCase();
  if (act.includes("CREATE") || act.includes("INSERT") || act.includes("CHECKOUT")) return "success";
  if (act.includes("DELETE") || act.includes("REVOKE") || act.includes("DROP")) return "danger";
  if (act.includes("UPDATE") || act.includes("ADJUST") || act.includes("EDIT")) return "purple";
  if (act.includes("LOGIN") || act.includes("AUTH")) return "default";
  return "slate";
}

export default function AuditPage() {
  const t = useT();
  const [search, setSearch] = useState("");
  const [action, setAction] = useState("");
  const [table, setTable] = useState("");
  const [userName, setUserName] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const fromDateApi = toApiDateInput(fromDate);
  const toDateApi = toApiDateInput(toDate);

  const { data, isLoading, isError } = useQuery({
    queryKey: ["audit-logs", search, action, table, userName, fromDateApi, toDateApi, page, pageSize],
    queryFn: () =>
      fetchAuditLogs({
        search,
        action,
        table,
        userName,
        fromDate: fromDateApi,
        toDate: toDateApi,
        page,
        pageSize,
      }),
  });

  const logs = useMemo(() => data?.logs ?? [], [data]);
  const totalCount = data?.total_count ?? 0;
  const totalPages = data?.total_pages ?? 1;
  const activePage = data?.page ?? page;

  const uniqueUsers = useMemo(
    () => new Set(logs.map((item) => item.user_email || "").filter(Boolean)).size,
    [logs],
  );

  const uniqueActions = useMemo(
    () => new Set(logs.map((item) => item.action).filter(Boolean)).size,
    [logs],
  );

  const actionOptions = data?.filter_options?.actions ?? [];
  const tableOptions = data?.filter_options?.tables ?? [];
  const userNameOptions = data?.filter_options?.user_names ?? [];

  return (
    <div className="space-y-6">
      {/* KPI Cards Strip */}
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard
          title={t("Matching Events")}
          value={String(totalCount)}
          icon={<ShieldAlert size={16} />}
          accent="blue"
          helperText={t("Total logs captured")}
        />
        <StatCard
          title={t("Active Actors")}
          value={String(uniqueUsers)}
          icon={<User size={16} />}
          accent="emerald"
          helperText={t("Distinct staff users")}
        />
        <StatCard
          title={t("Operation Types")}
          value={String(uniqueActions)}
          icon={<Activity size={16} />}
          accent="purple"
          helperText={t("Distinct action types")}
        />
      </div>

      {/* Filter Control Bar */}
      <Card className="p-4 space-y-3">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-6">
          <div className="xl:col-span-2">
            <label className="block text-xs font-medium text-slate-700">{t("Search Detail / ID")}</label>
            <div className="relative mt-1">
              <Search size={14} className="absolute left-2.5 top-2.5 text-slate-400" />
              <input
                type="text"
                placeholder={t("Action, record ID, or message...")}
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                className="h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 pl-8 pr-3 text-xs text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="audit-action-type" className="block text-xs font-medium text-slate-700">{t("Action Type")}</label>
            <select
              id="audit-action-type"
              value={action}
              onChange={(e) => {
                setAction(e.target.value);
                setPage(1);
              }}
              className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-2.5 text-xs text-slate-700 focus:border-slate-900 focus:outline-none"
            >
              <option value="">{t("All Actions")}</option>
              {actionOptions.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="audit-target-table" className="block text-xs font-medium text-slate-700">{t("Target Table")}</label>
            <select
              id="audit-target-table"
              value={table}
              onChange={(e) => {
                setTable(e.target.value);
                setPage(1);
              }}
              className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-2.5 text-xs text-slate-700 focus:border-slate-900 focus:outline-none"
            >
              <option value="">{t("All Tables")}</option>
              {tableOptions.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="audit-actor" className="block text-xs font-medium text-slate-700">{t("Actor")}</label>
            <select
              id="audit-actor"
              value={userName}
              onChange={(e) => {
                setUserName(e.target.value);
                setPage(1);
              }}
              className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-2.5 text-xs text-slate-700 focus:border-slate-900 focus:outline-none"
            >
              <option value="">{t("All Users")}</option>
              {userNameOptions.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end">
            <Button
              variant="secondary"
              size="sm"
              className="h-9 w-full border-slate-200 text-xs"
              onClick={() => {
                setSearch("");
                setAction("");
                setTable("");
                setUserName("");
                setFromDate("");
                setToDate("");
                setPage(1);
              }}
            >
              <RotateCcw size={12} />
              {t("Reset Filters")}
            </Button>
          </div>
        </div>
      </Card>

      {/* Main Audit Log Table */}
      <Card className="overflow-hidden">
        <div className="border-b border-slate-100 p-4 flex items-center justify-between">
          <h3 className="text-sm font-semibold tracking-tight text-slate-900">
            {t("Event Log ({totalCount})", { totalCount })}
          </h3>
          <span className="text-xs text-slate-400">{t("Chronological feed")}</span>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full text-xs">
            <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-100">
              <tr>
                <th className="p-3 text-left">{t("Timestamp")}</th>
                <th className="p-3 text-left">{t("Operation")}</th>
                <th className="p-3 text-left">{t("Resource Table")}</th>
                <th className="p-3 text-left">{t("Actor")}</th>
                <th className="p-3 text-left">{t("IP Address")}</th>
                <th className="p-3 text-left">{t("Event Details")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-400">
                    {t("Loading audit trail...")}
                  </td>
                </tr>
              ) : isError ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-rose-600">
                    {t("Failed to load security audit logs.")}
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-400">
                    {t("No audit records match the current filter criteria.")}
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/50 transition-colors">
                    <td className="p-3 whitespace-nowrap font-mono tabular-nums text-slate-500 text-[11px]">
                      {formatDateTime(log.created_at)}
                    </td>
                    <td className="p-3">
                      <Badge variant={getActionBadgeVariant(log.action)} size="sm">
                        {log.action}
                      </Badge>
                    </td>
                    <td className="p-3 font-mono text-slate-600 text-[11px]">
                      {log.table_name || "-"}
                    </td>
                    <td className="p-3">
                      <p className="font-semibold text-slate-900">{log.user_name || t("System")}</p>
                      {log.user_email ? (
                        <p className="text-[10px] text-slate-400">{log.user_email}</p>
                      ) : null}
                    </td>
                    <td className="p-3 font-mono text-slate-400 text-[11px]">
                      {log.ip_address || "-"}
                    </td>
                    <td className="p-3 text-slate-700 max-w-md break-words font-mono text-[11px]">
                      {log.detail}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination footer */}
        <div className="flex items-center justify-between border-t border-slate-100 p-3 text-xs text-slate-500">
          <span>
            {t("Showing {count} of {totalCount} events", { count: logs.length, totalCount })}
          </span>
          <div className="flex items-center gap-1">
            <Button
              size="xs"
              aria-label={t("Previous page")}
              variant="secondary"
              onClick={() => setPage((p) => Math.max(p - 1, 1))}
              disabled={activePage <= 1}
            >
              <ChevronLeft size={12} />
            </Button>
            <span className="px-2 font-mono text-[11px]">
              {activePage} / {totalPages}
            </span>
            <Button
              size="xs"
              aria-label={t("Next page")}
              variant="secondary"
              onClick={() => setPage((p) => Math.min(p + 1, totalPages))}
              disabled={activePage >= totalPages}
            >
              <ChevronRight size={12} />
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}


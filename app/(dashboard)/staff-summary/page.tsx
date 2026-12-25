"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Search,
  ShoppingBag,
  TrendingUp,
  Users,
} from "lucide-react";
import { useT } from "@/components/providers/LanguageProvider";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { StatCard } from "@/components/ui/StatCard";
import { formatDateTime, formatTaka } from "@/lib/utils";

type RangeFilter = "day" | "week" | "month" | "year" | "all";

type StaffSalesRow = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  is_active: number;
  sale_count: number;
  total_sales: string;
  total_paid: string;
  total_due: string;
  last_sale_at: string | null;
};

type StaffSummaryResponse = {
  staffs: StaffSalesRow[];
  range: RangeFilter;
  summary: {
    total_staff: number;
    sale_count: number;
    total_sales: string;
    total_paid: string;
    total_due: string;
  };
  pagination: {
    page: number;
    page_size: number;
    total_count: number;
    total_pages: number;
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

const rangeLabelMap: Record<RangeFilter, string> = {
  day: "Today",
  week: "This Week",
  month: "This Month",
  year: "This Year",
  all: "All Time",
};

async function fetchStaffSummary(filters: {
  search: string;
  range: RangeFilter;
  includeInactive: boolean;
  page: number;
  pageSize: number;
}) {
  const params = new URLSearchParams({
    range: filters.range,
    page: String(filters.page),
    pageSize: String(filters.pageSize),
  });

  if (filters.search.trim()) params.set("q", filters.search.trim());
  if (filters.includeInactive) params.set("includeInactive", "1");

  const res = await fetch(`/api/staff-summary?${params.toString()}`, { cache: "no-store" });
  const payload = (await res.json()) as ApiSuccess<StaffSummaryResponse> | ApiErrorPayload;
  if (!res.ok || !payload.success) {
    throw new Error((payload as ApiErrorPayload).message ?? "Failed to load staff summary");
  }
  return payload.data;
}

export default function StaffSummaryPage() {
  const t = useT();
  const [search, setSearch] = useState("");
  const [range, setRange] = useState<RangeFilter>("month");
  const [includeInactive, setIncludeInactive] = useState(true);
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const { data, isLoading, isError } = useQuery({
    queryKey: ["staff-summary", search, range, includeInactive, page, pageSize],
    queryFn: () =>
      fetchStaffSummary({
        search,
        range,
        includeInactive,
        page,
        pageSize,
      }),
  });

  const staffs = data?.staffs ?? [];
  const summary = data?.summary ?? {
    total_staff: 0,
    sale_count: 0,
    total_sales: "0.00",
    total_paid: "0.00",
    total_due: "0.00",
  };

  const pagination = useMemo(
    () =>
      data?.pagination ?? {
        page,
        page_size: pageSize,
        total_count: staffs.length,
        total_pages: 1,
      },
    [data, page, pageSize, staffs.length],
  );

  return (
    <div className="space-y-6">
      {/* Range Selector Bar */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg">
          {(Object.keys(rangeLabelMap) as RangeFilter[]).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => {
                setRange(r);
                setPage(1);
              }}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                range === r
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {t(rangeLabelMap[r])}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Cards Strip */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          title={t("Active Cashiers")}
          value={String(summary.total_staff)}
          icon={<Users size={16} />}
          accent="blue"
          helperText={t(rangeLabelMap[range])}
        />
        <StatCard
          title={t("Invoices Processed")}
          value={String(summary.sale_count)}
          icon={<ShoppingBag size={16} />}
          accent="orange"
          helperText={t("Total completed sales")}
        />
        <StatCard
          title={t("Gross Generated Sales")}
          value={formatTaka(summary.total_sales)}
          icon={<TrendingUp size={16} />}
          accent="emerald"
          helperText={t("Total revenue volume")}
        />
        <StatCard
          title={t("Collected Cash/Card")}
          value={formatTaka(summary.total_paid)}
          icon={<CreditCard size={16} />}
          accent="purple"
          helperText={t("Due: {amount}", { amount: formatTaka(summary.total_due) })}
        />
      </div>

      {/* Main Staff Leaderboard Table */}
      <Card className="overflow-hidden">
        <div className="border-b border-slate-100 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold tracking-tight text-slate-900">
              {t("Cashier Performance Breakdown")}
            </h3>
            <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={includeInactive}
                onChange={(e) => {
                  setIncludeInactive(e.target.checked);
                  setPage(1);
                }}
                className="h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
              />
              {t("Show deactivated staff")}
            </label>
          </div>

          <div className="relative max-w-sm">
            <Search size={14} className="absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              placeholder={t("Search staff by name, email or phone...")}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 pl-8 pr-3 text-xs text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full text-xs">
            <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-100">
              <tr>
                <th className="p-3 text-left">{t("Staff Member")}</th>
                <th className="p-3 text-left">{t("Status")}</th>
                <th className="p-3 text-right">{t("Orders Handled")}</th>
                <th className="p-3 text-right">{t("Total Revenue")}</th>
                <th className="p-3 text-right">{t("Amount Collected")}</th>
                <th className="p-3 text-right">{t("Remaining Due")}</th>
                <th className="p-3 text-left">{t("Latest Transaction")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-400">
                    {t("Loading performance metrics...")}
                  </td>
                </tr>
              ) : isError ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-rose-600">
                    {t("Failed to load staff performance summary.")}
                  </td>
                </tr>
              ) : staffs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-400">
                    {t("No sales recorded for this staff member in the selected time range.")}
                  </td>
                </tr>
              ) : (
                staffs.map((staff) => (
                  <tr key={staff.id} className="hover:bg-slate-50/50 transition-colors">
                    <td className="p-3">
                      <p className="font-semibold text-slate-900">{staff.name}</p>
                      <p className="text-[11px] text-slate-400">{staff.email}</p>
                    </td>
                    <td className="p-3">
                      {staff.is_active === 1 ? (
                        <Badge variant="success" size="sm" dot>
                          {t("Active")}
                        </Badge>
                      ) : (
                        <Badge variant="slate" size="sm">
                          {t("Inactive")}
                        </Badge>
                      )}
                    </td>
                    <td className="p-3 text-right font-mono tabular-nums text-slate-700 font-semibold">
                      {staff.sale_count}
                    </td>
                    <td className="p-3 text-right font-mono tabular-nums font-bold text-slate-900">
                      {formatTaka(staff.total_sales)}
                    </td>
                    <td className="p-3 text-right font-mono tabular-nums text-emerald-600 font-semibold">
                      {formatTaka(staff.total_paid)}
                    </td>
                    <td className="p-3 text-right font-mono tabular-nums text-amber-600 font-semibold">
                      {formatTaka(staff.total_due)}
                    </td>
                    <td className="p-3 text-slate-400 tabular-nums text-[11px]">
                      {staff.last_sale_at ? formatDateTime(staff.last_sale_at) : "-"}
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
            {t("Showing {count} of {totalCount} members", { count: staffs.length, totalCount: pagination.total_count })}
          </span>
          <div className="flex items-center gap-1">
            <Button
              size="xs"
              aria-label={t("Previous page")}
              variant="secondary"
              onClick={() => setPage((p) => Math.max(p - 1, 1))}
              disabled={page <= 1}
            >
              <ChevronLeft size={12} />
            </Button>
            <span className="px-2 font-mono text-[11px]">
              {page} / {pagination.total_pages}
            </span>
            <Button
              size="xs"
              aria-label={t("Next page")}
              variant="secondary"
              onClick={() => setPage((p) => Math.min(p + 1, pagination.total_pages))}
              disabled={page >= pagination.total_pages}
            >
              <ChevronRight size={12} />
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}


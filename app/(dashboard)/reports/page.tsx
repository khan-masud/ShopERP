"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { FileSpreadsheet, FileText, Printer } from "lucide-react";
import { useT } from "@/components/providers/LanguageProvider";
import { BranchFilter } from "@/components/common/BranchFilter";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { StatCard } from "@/components/ui/StatCard";
import { paymentMethodLabel } from "@/lib/payment-methods";
import {
  exportReportExcel,
  exportReportPdf,
  formatMonth,
  formatUnits,
  isNumericCell,
  isNumericColumn,
  moneyCell,
  printReport,
  textCell,
  unitsCell,
  type ReportCell,
  type ReportDocument,
  type ReportTableDocument,
} from "@/lib/report-document";
import {
  fitGrouping,
  isValidRange,
  lastDays,
  yesterdayRange,
  type GroupBy,
  type ReportRange,
} from "@/lib/report-ranges";
import { useBranches } from "@/lib/use-branches";
import { formatDate, formatTaka, shopDateKey } from "@/lib/utils";

const templateLabels = {
  selling: "Selling Report",
  due: "Due Report",
  stock: "Stock Report",
  expense: "Expense Report",
  customer: "Customer Report",
  profit: "Profit Report",
  payment: "Payment Report",
  supplier: "Supplier Report",
};

type ReportTemplateKey = keyof typeof templateLabels;

type ReportValue = string | number | null;
type StatAccent = "blue" | "green" | "orange" | "red";
type SummaryItem = { label: string; value: string; accent: StatAccent };

type ReportTable = {
  key: string;
  title: string;
  columns: string[];
  rows: Array<Record<string, ReportValue>>;
};

type TemplateReportResponse = {
  summary: {
    sale_count: number;
    sales_total: number;
    refund_total: number;
    due_total: number;
    paid_total: number;
    collected_total: number;
    expenses_total: number;
    purchase_total: number;
    gross_profit: number;
    net_profit: number;
    outstanding_due: number;
    supplier_purchases: number;
    supplier_payments: number;
    supplier_due: number;
    today_due_amount: number;
    today_due_customers: number;
    total_customers: number;
    due_customers: number;
    stock_in_units: number;
    stock_out_units: number;
    stock_adjustment_units: number;
    payments_by_method: Array<{ method: string; net_amount: number }>;
  };
  table: ReportTable;
  extra_tables: ReportTable[];
  pagination: {
    page: number;
    total_rows: number;
    total_pages: number;
    has_prev: boolean;
    has_next: boolean;
  };
};

type ApiPayload<T> = { success: boolean; data?: T; message?: string };

const presets = {
  today: { label: "Today", range: () => lastDays(1) },
  yesterday: { label: "Yesterday", range: yesterdayRange },
  last_week: { label: "Last 7 Days", range: () => lastDays(7) },
  last_month: { label: "Last 30 Days", range: () => lastDays(30) },
  last_year: { label: "Last Year", range: () => lastDays(365, "month") },
  alltime: {
    label: "All Time",
    range: (): ReportRange => ({ from: "2000-01-01", to: shopDateKey(), groupBy: "month" }),
  },
};

type RangePreset = keyof typeof presets | "custom";

type ReportFilters = ReportRange & { branchId: string; template: ReportTemplateKey; preset: RangePreset };

const specialReports = [
  { key: "daily", title: "Daily Report", range: () => lastDays(1) },
  { key: "previous_day", title: "Previous Day Report", range: yesterdayRange },
  { key: "last_week", title: "Last 7 Days Report", range: () => lastDays(7) },
  { key: "last_15_days", title: "Last 15 Days Report", range: () => lastDays(15) },
  { key: "last_month", title: "Last 30 Days Report", range: () => lastDays(30) },
  { key: "last_3_month", title: "Last 3 Months Report", range: () => lastDays(90, "month") },
  { key: "last_6_month", title: "Last 6 Months Report", range: () => lastDays(180, "month") },
  { key: "last_12_month", title: "Last 12 Months Report", range: () => lastDays(365, "month") },
];

/** Their cells hold words of the app, not names that people typed. */
const TRANSLATED_COLUMNS = new Set(["Type", "Change Type", "Category", "Method"]);

const SCREEN_PAGE_SIZE = 20;
const EXPORT_PAGE_SIZE = 200;
const MAX_EXPORT_PAGES = 100;

const defaultFilters = (): ReportFilters => ({
  template: "selling",
  branchId: "all",
  preset: "today",
  ...presets.today.range(),
});

function toCell(column: string, value: ReportValue): ReportCell {
  const name = column.toLowerCase();

  if (typeof value !== "number") {
    return textCell(name === "month" ? formatMonth(String(value ?? "")) : String(value ?? ""));
  }

  if (name.includes("margin")) {
    return { text: `${value.toFixed(2)}%`, value };
  }

  const isMoney =
    /amount|profit|sales|due|paid|expense/.test(name) && !/units|entries/.test(name);
  return isMoney ? moneyCell(value) : unitsCell(value);
}

function toTable(table: ReportTable): ReportTableDocument {
  return {
    title: table.title,
    columns: table.columns,
    rows: table.rows.map((row) => table.columns.map((column) => toCell(column, row[column] ?? null))),
  };
}

function getSummaryItemsForTemplate(
  template: ReportTemplateKey,
  summary: TemplateReportResponse["summary"],
): SummaryItem[] {
  switch (template) {
    case "selling":
      return [
        { label: "Sell", value: String(summary.sale_count), accent: "blue" as const },
        { label: "Sales Total", value: formatTaka(summary.sales_total), accent: "green" as const },
        { label: "Refunded", value: formatTaka(summary.refund_total), accent: "red" as const },
        { label: "Paid Total", value: formatTaka(summary.paid_total), accent: "blue" as const },
        { label: "Due Total", value: formatTaka(summary.due_total), accent: "orange" as const },
      ];
    case "due":
      return [
        { label: "Due Customer (Range)", value: String(summary.today_due_customers), accent: "blue" as const },
        { label: "Total Due Customer", value: String(summary.due_customers), accent: "orange" as const },
        { label: "Due Amount (Range)", value: formatTaka(summary.today_due_amount), accent: "orange" as const },
        { label: "Total Due Amount", value: formatTaka(summary.outstanding_due), accent: "red" as const },
      ];
    case "stock":
      return [
        { label: "Stock In Units", value: formatUnits(summary.stock_in_units), accent: "green" as const },
        { label: "Stock Out Units", value: formatUnits(summary.stock_out_units), accent: "red" as const },
        { label: "Stock Adj. Units", value: formatUnits(summary.stock_adjustment_units), accent: "orange" as const },
      ];
    case "expense":
      return [
        { label: "Total Expenses", value: formatTaka(summary.expenses_total), accent: "red" as const },
      ];
    case "customer":
      return [
        { label: "Total Customers", value: String(summary.total_customers), accent: "blue" as const },
        { label: "Total Sell Amount", value: formatTaka(summary.sales_total), accent: "green" as const },
        { label: "Due Customers", value: String(summary.due_customers), accent: "orange" as const },
        { label: "Total Due", value: formatTaka(summary.outstanding_due), accent: "red" as const },
      ];
    case "payment":
      return [
        { label: "Received", value: formatTaka(summary.collected_total), accent: "green" as const },
        ...summary.payments_by_method.map((item) => ({
          label: paymentMethodLabel(item.method),
          value: formatTaka(item.net_amount),
          accent: "blue" as const,
        })),
      ];
    case "supplier":
      return [
        { label: "Goods Received", value: formatTaka(summary.supplier_purchases), accent: "blue" as const },
        { label: "Paid to Suppliers", value: formatTaka(summary.supplier_payments), accent: "green" as const },
        { label: "Due to Suppliers", value: formatTaka(summary.supplier_due), accent: "red" as const },
      ];
    case "profit":
      return [
        { label: "Sales Total", value: formatTaka(summary.sales_total), accent: "blue" as const },
        { label: "Expenses Without Stock Purchase", value: formatTaka(summary.expenses_total - summary.purchase_total), accent: "red" as const },
        { label: "Gross Profit", value: formatTaka(summary.gross_profit), accent: "green" as const },
        { label: "Net Profit", value: formatTaka(summary.net_profit), accent: summary.net_profit >= 0 ? "green" : "red" },
      ];
    default:
      return [];
  }
}

async function fetchTemplateReport(filters: ReportFilters, page: number, pageSize = SCREEN_PAGE_SIZE) {
  const params = new URLSearchParams({
    template: filters.template,
    from: filters.from,
    to: filters.to,
    groupBy: filters.groupBy,
    branchId: filters.branchId,
    page: String(page),
    pageSize: String(pageSize),
  });

  const res = await fetch(`/api/reports/template?${params.toString()}`, { cache: "no-store" });
  const payload = (await res.json()) as ApiPayload<TemplateReportResponse>;

  if (!res.ok || !payload.success || !payload.data) {
    throw new Error(payload.message ?? "Failed to load the report");
  }

  return payload.data;
}

/** The screen shows one page, but paper and files need every row. */
async function loadFullReport(filters: ReportFilters, branchName: string | null): Promise<ReportDocument> {
  const first = await fetchTemplateReport(filters, 1, EXPORT_PAGE_SIZE);
  if (first.pagination.total_pages > MAX_EXPORT_PAGES) {
    throw new Error("This report is too long to export. Choose a shorter range or group by month");
  }

  const rows = [...first.table.rows];
  for (let page = 2; page <= first.pagination.total_pages; page += 1) {
    rows.push(...(await fetchTemplateReport(filters, page, EXPORT_PAGE_SIZE)).table.rows);
  }

  return {
    title: branchName ? `${templateLabels[filters.template]}, ${branchName}` : templateLabels[filters.template],
    fileName: `report-${filters.template}-${filters.from}-to-${filters.to}`,
    from: filters.from,
    to: filters.to,
    groupBy: filters.groupBy,
    generatedAt: new Date().toISOString(),
    summary: getSummaryItemsForTemplate(filters.template, first.summary),
    tables: [{ ...first.table, rows }, ...first.extra_tables].map(toTable),
  };
}

export default function ReportsPage() {
  const t = useT();
  const [draftFilters, setDraftFilters] = useState<ReportFilters>(defaultFilters);
  const [appliedFilters, setAppliedFilters] = useState<ReportFilters>(defaultFilters);
  const { branches } = useBranches();
  const [tablePage, setTablePage] = useState(1);
  const [isExporting, setIsExporting] = useState(false);
  const [showSpecialCustomRange, setShowSpecialCustomRange] = useState(false);
  const [specialRange, setSpecialRange] = useState<ReportRange>(() => lastDays(1));

  const {
    data: reportData,
    isLoading: reportLoading,
    error: reportError,
  } = useQuery({
    queryKey: ["template-report", appliedFilters, tablePage],
    queryFn: () => fetchTemplateReport(appliedFilters, tablePage),
  });
  const branchName = branches.find((branch) => branch.id === appliedFilters.branchId)?.name ?? null;
  const table = reportData ? toTable(reportData.table) : null;

  function applyFilters(next: ReportFilters) {
    setDraftFilters(next);
    setAppliedFilters(next);
    setTablePage(1);
  }

  function handleGenerate() {
    if (!isValidRange(draftFilters.from, draftFilters.to)) {
      toast.error(t("Please select a valid date range."));
      return;
    }

    applyFilters({ ...draftFilters, ...fitGrouping(draftFilters) });
  }

  function handleReset() {
    applyFilters(defaultFilters());
    setSpecialRange(lastDays(1));
    setShowSpecialCustomRange(false);
  }

  async function exportWith(action: (report: ReportDocument) => Promise<unknown> | unknown) {
    setIsExporting(true);
    try {
      await action(await loadFullReport(appliedFilters, branchName));
    } catch (error) {
      toast.error(t((error as Error).message));
    } finally {
      setIsExporting(false);
    }
  }

  function handlePrint() {
    void exportWith((report) => {
      if (!printReport(report)) throw new Error("This browser cannot print the report");
    });
  }

  function handleExportPdf() {
    void exportWith(async (report) => {
      if ((await exportReportPdf(report)) === "print") {
        toast(t("This report has Bangla text. Choose “Save as PDF” in the print window"), { duration: 8000 });
      }
    });
  }

  function handleExportExcel() {
    void exportWith(exportReportExcel);
  }

  function openSpecialReport(key: string, label: string, range: ReportRange) {
    if (!isValidRange(range.from, range.to)) {
      toast.error(t("Please enter a valid custom range"));
      return;
    }

    const params = new URLSearchParams({
      key,
      label,
      branchId: appliedFilters.branchId,
      ...fitGrouping(range),
    });
    window.open(`/reports/special-preview?${params.toString()}`, "_blank", "noopener,noreferrer");
  }

  const showCustomGroupByControl = draftFilters.preset === "custom";

  return (
    <div className="space-y-6">
      {/* Report Generator Controls */}
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <h3 className="text-sm font-semibold tracking-tight text-slate-900">
            {t("Report Parameters")}
          </h3>
          <div className="flex flex-wrap items-center gap-1">
            <BranchFilter
              value={draftFilters.branchId}
              onChange={(branchId) => applyFilters({ ...draftFilters, branchId })}
              className="mr-2 h-7 rounded-md border border-slate-300/90 bg-white px-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            />
            {(Object.keys(presets) as Array<keyof typeof presets>).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => applyFilters({ ...draftFilters, preset, ...presets[preset].range() })}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  draftFilters.preset === preset
                    ? "bg-primary text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {t(presets[preset].label)}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-12">
          <div className="xl:col-span-3">
            <label htmlFor="reports-template" className="block text-xs font-medium text-slate-700">{t("Template")}</label>
            <select
              id="reports-template"
              value={draftFilters.template}
              onChange={(e) =>
                setDraftFilters((prev) => ({
                  ...prev,
                  template: e.target.value as ReportTemplateKey,
                }))
              }
              className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-2.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            >
              {Object.entries(templateLabels).map(([key, label]) => (
                <option key={key} value={key}>
                  {t(label)}
                </option>
              ))}
            </select>
          </div>

          <div className="xl:col-span-2">
            <label htmlFor="reports-from-date" className="block text-xs font-medium text-slate-700">{t("From Date")}</label>
            <input
              id="reports-from-date"
              type="date"
              value={draftFilters.from}
              onChange={(e) =>
                setDraftFilters((prev) => ({
                  ...prev,
                  preset: "custom",
                  from: e.target.value,
                }))
              }
              className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-2.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div className="xl:col-span-2">
            <label htmlFor="reports-to-date" className="block text-xs font-medium text-slate-700">{t("To Date")}</label>
            <input
              id="reports-to-date"
              type="date"
              value={draftFilters.to}
              onChange={(e) =>
                setDraftFilters((prev) => ({
                  ...prev,
                  preset: "custom",
                  to: e.target.value,
                }))
              }
              className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-2.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div className="xl:col-span-2">
            <label className="block text-xs font-medium text-slate-700">{t("Grouping")}</label>
            {showCustomGroupByControl ? (
              <select
                value={draftFilters.groupBy}
                onChange={(e) =>
                  setDraftFilters((prev) => ({
                    ...prev,
                    groupBy: e.target.value as GroupBy,
                  }))
                }
                className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-2.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
              >
                <option value="day">{t("By Day")}</option>
                <option value="month">{t("By Month")}</option>
              </select>
            ) : (
              <div className="mt-1 flex h-9 items-center rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 text-xs text-slate-600">
                {draftFilters.groupBy === "day" ? t("Day-wise") : t("Month-wise")}
              </div>
            )}
          </div>

          <div className="xl:col-span-3 flex items-end gap-2">
            <Button
              onClick={handleGenerate}
              size="sm"
              className="h-9 flex-1 bg-primary hover:bg-primary-hover text-white font-semibold shadow-xs"
            >
              {t("Generate Report")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleReset}
              className="h-9 text-slate-500 hover:bg-slate-100"
            >
              {t("Reset")}
            </Button>
          </div>
        </div>
      </Card>

      {/* Generated Report Summary Stats */}
      {reportLoading ? (
        <Card className="p-8 text-center text-xs text-slate-400">
          {t("Generating template analysis...")}
        </Card>
      ) : null}
      {reportError ? (
        <Card className="p-8 text-center text-xs text-rose-600">
          {t(reportError.message)}
        </Card>
      ) : null}

      {reportData && table ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            {getSummaryItemsForTemplate(appliedFilters.template, reportData.summary).map((item, i) => (
              <StatCard key={i} title={t(item.label)} value={item.value} accent={item.accent} />
            ))}
          </div>

          {/* Main Report Table */}
          <Card className="overflow-hidden">
            <div className="border-b border-slate-100 p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-bold tracking-tight text-slate-900">
                    {t(table.title)}
                  </h3>
                  <Badge variant="slate" size="sm">
                    {t("{totalRows} Rows", { totalRows: reportData.pagination.total_rows })}
                  </Badge>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {t("Period: {date} – {date2} • Grouped by: {grouping}", { date: formatDate(appliedFilters.from), date2: formatDate(appliedFilters.to), grouping: appliedFilters.groupBy === "day" ? t("Day") : t("Month") })}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={handlePrint}
                  disabled={isExporting}
                  className="border-slate-200 bg-white hover:bg-slate-50 shadow-2xs text-xs font-medium"
                >
                  <Printer size={13} />
                  {t("Print")}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={handleExportPdf}
                  disabled={isExporting}
                  className="border-slate-200 bg-white hover:bg-slate-50 shadow-2xs text-xs font-medium"
                >
                  <FileText size={13} />
                  {t("Export PDF")}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={handleExportExcel}
                  disabled={isExporting}
                  className="border-slate-200 bg-white hover:bg-slate-50 shadow-2xs text-xs font-medium"
                >
                  <FileSpreadsheet size={13} />
                  {t("Export Excel")}
                </Button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-full text-xs">
                <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-100">
                  <tr>
                    {table.columns.map((column, index) => (
                      <th
                        key={column}
                        className={`p-3 ${isNumericColumn(table, index) ? "text-right" : "text-left"}`}
                      >
                        {t(column)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {table.rows.length === 0 ? (
                    <tr>
                      <td colSpan={table.columns.length} className="p-8 text-center text-slate-400">
                        {t("No data available for this date range.")}
                      </td>
                    </tr>
                  ) : (
                    table.rows.map((row, index) => (
                      <tr key={index} className="hover:bg-slate-50/60 transition-colors">
                        {row.map((cell, cellIndex) => (
                          <td
                            key={cellIndex}
                            className={`p-3 ${
                              isNumericCell(cell)
                                ? "text-right font-mono tabular-nums text-slate-900"
                                : "text-left text-slate-700"
                            }`}
                          >
                            {TRANSLATED_COLUMNS.has(table.columns[cellIndex]) ? t(cell.text) : cell.text}
                          </td>
                        ))}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination footer */}
            <div className="flex items-center justify-between border-t border-slate-100 p-3 text-xs text-slate-500">
              <span>
                {t("Page {page} of {totalPages}", { page: reportData.pagination.page, totalPages: reportData.pagination.total_pages })}
              </span>
              <div className="flex gap-1">
                <Button
                  size="xs"
                  variant="secondary"
                  disabled={!reportData.pagination.has_prev}
                  onClick={() => setTablePage((prev) => Math.max(prev - 1, 1))}
                >
                  {t("Previous")}
                </Button>
                <Button
                  size="xs"
                  variant="secondary"
                  disabled={!reportData.pagination.has_next}
                  onClick={() => setTablePage((prev) => prev + 1)}
                >
                  {t("Next")}
                </Button>
              </div>
            </div>
          </Card>
        </>
      ) : null}

      {/* Quick Launch Special Summary Cards */}
      <Card className="p-4 space-y-4">
        <div className="border-b border-slate-100 pb-3">
          <h3 className="text-sm font-semibold tracking-tight text-slate-900">
            {t("Pre-Formatted Executive Summary Reports")}
          </h3>
          <p className="text-xs text-slate-500">
            {t("Open comprehensive multi-dimensional reports in a new printable preview window")}
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {specialReports.map((report) => (
            <SpecialReportButton
              key={report.key}
              title={t(report.title)}
              onClick={() => openSpecialReport(report.key, report.title, report.range())}
            />
          ))}
          <SpecialReportButton
            title={t("Custom Range Report")}
            onClick={() => setShowSpecialCustomRange(true)}
          />
        </div>

        {showSpecialCustomRange ? (
          <div className="mt-4 grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 md:grid-cols-4">
            <div>
              <label htmlFor="reports-custom-from" className="block text-xs font-medium text-slate-700">{t("Custom From")}</label>
              <input
                id="reports-custom-from"
                type="date"
                value={specialRange.from}
                onChange={(e) => setSpecialRange((prev) => ({ ...prev, from: e.target.value }))}
                className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="reports-custom-to" className="block text-xs font-medium text-slate-700">{t("Custom To")}</label>
              <input
                id="reports-custom-to"
                type="date"
                value={specialRange.to}
                onChange={(e) => setSpecialRange((prev) => ({ ...prev, to: e.target.value }))}
                className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="reports-group-by" className="block text-xs font-medium text-slate-700">{t("Group By")}</label>
              <select
                id="reports-group-by"
                value={specialRange.groupBy}
                onChange={(e) => setSpecialRange((prev) => ({ ...prev, groupBy: e.target.value as GroupBy }))}
                className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-700 focus:border-slate-900 focus:outline-none"
              >
                <option value="day">{t("By Day")}</option>
                <option value="month">{t("By Month")}</option>
              </select>
            </div>
            <div className="flex items-end">
              <Button
                className="h-9 w-full bg-primary hover:bg-primary-hover text-white font-semibold"
                onClick={() => openSpecialReport("custom", "Custom Range Report", specialRange)}
              >
                {t("Open Custom Report")}
              </Button>
            </div>
          </div>
        ) : null}
      </Card>
    </div>
  );
}


function SpecialReportButton({ title, onClick }: { title: string; onClick: () => void }) {
  const t = useT();
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-xl border border-slate-200/90 bg-slate-50/40 p-3.5 text-left transition hover:border-slate-900 hover:bg-white hover:shadow-xs"
    >
      <p className="text-xs font-bold text-slate-900">{title}</p>
      <p className="mt-0.5 text-[11px] text-slate-500">{t("Open in a new tab")}</p>
    </button>
  );
}

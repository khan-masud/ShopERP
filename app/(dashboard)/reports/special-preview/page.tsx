"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import toast from "react-hot-toast";
import { useT } from "@/components/providers/LanguageProvider";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { StatCard } from "@/components/ui/StatCard";
import { paymentMethodLabel } from "@/lib/payment-methods";
import {
  exportReportExcel,
  exportReportPdf,
  formatMonth,
  formatUnits,
  moneyCell,
  printReport,
  textCell,
  unitsCell,
  type ReportDocument,
} from "@/lib/report-document";
import { isValidRange, type GroupBy } from "@/lib/report-ranges";
import { useBranches } from "@/lib/use-branches";
import { formatDate, formatDateTime, formatTaka } from "@/lib/utils";

type ApiSuccess<T> = {
  success: true;
  data: T;
};

type ApiErrorPayload = {
  success: false;
  message?: string;
};

type SummaryResponse = {
  range: {
    from: string;
    to: string;
    group_by: GroupBy;
  };
  summary: {
    refund_total: number;
    sale_count: number;
    sales_total: number;
    due_total: number;
    due_collected: number;
    expense_total: number;
    gross_profit: number;
    net_profit: number;
    sales_amount_collected: number;
    net_sales_amount: number;
    total_customers: number;
    due_customers_count: number;
    outstanding_due: number;
  };
  trend: Array<{
    period: string;
    sale_count: number;
    sales_total: number;
    due_total: number;
    due_collected: number;
    expense_total: number;
    gross_profit: number;
    net_profit: number;
  }>;
  payments_by_method: Array<{ method: string; net_amount: number }>;
  inventory: {
    snapshot: {
      total_products: number;
      total_stock_units: number;
      low_stock_count: number;
      out_of_stock_count: number;
      stock_value_buy: number;
      stock_value_sell: number;
    };
    movement: {
      restocked_units: number;
      sold_units: number;
      adjustment_net_units: number;
    };
  };
  expense_breakdown: Array<{
    category: string;
    expense_count: number;
    total_amount: number;
  }>;
  top_due_customers: Array<{
    id: string;
    name: string | null;
    phone: string;
    due: number;
  }>;
  stock_changes: Array<{
    id: string;
    product_id: string;
    product_name: string;
    entry_count: number;
    restocked_units: number;
    sold_units: number;
    adjustment_units: number;
    net_change_units: number;
    last_changed_at: string;
  }>;
};

const formatPeriod = (period: string, groupBy: GroupBy) =>
  groupBy === "month" ? formatMonth(period) : formatDate(period);

function paginateRows<T>(rows: T[], page: number, pageSize: number) {
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const safePage = Math.min(Math.max(page, 1), totalPages);
  const offset = (safePage - 1) * pageSize;

  return {
    rows: rows.slice(offset, offset + pageSize),
    page: safePage,
    totalPages,
    totalCount: rows.length,
  };
}

function getSummaryItems(report: SummaryResponse) {
  return [
    { label: "Sell", value: String(report.summary.sale_count) },
    { label: "Sales Total", value: formatTaka(report.summary.sales_total) },
    { label: "Total Due", value: formatTaka(report.summary.due_total) },
    { label: "Due Collected", value: formatTaka(report.summary.due_collected) },
    { label: "Refunded", value: formatTaka(report.summary.refund_total) },
    ...report.payments_by_method.map((item) => ({
      label: `Received by ${paymentMethodLabel(item.method)}`,
      value: formatTaka(item.net_amount),
    })),
    { label: "Total Expenses", value: formatTaka(report.summary.expense_total) },
    { label: "Gross Profit", value: formatTaka(report.summary.gross_profit) },
    { label: "Net Profit", value: formatTaka(report.summary.net_profit) },
    { label: "Money Received", value: formatTaka(report.summary.sales_amount_collected) },
    { label: "Received After Expenses", value: formatTaka(report.summary.net_sales_amount) },
    { label: "Total Customers", value: String(report.summary.total_customers) },
    { label: "Due Customers", value: String(report.summary.due_customers_count) },
    { label: "Total Due (Overall)", value: formatTaka(report.summary.outstanding_due) },
    { label: "Total Products", value: String(report.inventory.snapshot.total_products) },
    { label: "Low Stock Products", value: String(report.inventory.snapshot.low_stock_count) },
    { label: "Out Of Stock Products", value: String(report.inventory.snapshot.out_of_stock_count) },
    { label: "Stock In Units", value: formatUnits(report.inventory.movement.restocked_units) },
    { label: "Stock Out Units", value: formatUnits(report.inventory.movement.sold_units) },
    { label: "Stock Adj. Units", value: formatUnits(report.inventory.movement.adjustment_net_units) },
  ];
}

async function fetchRangeSummary(from: string, to: string, groupBy: GroupBy, branchId: string) {
  const params = new URLSearchParams({ from, to, groupBy, branchId });

  const res = await fetch(`/api/reports/range?${params.toString()}`, {
    cache: "no-store",
  });

  const payload = (await res.json()) as ApiSuccess<SummaryResponse> | ApiErrorPayload;

  if (!res.ok || !payload.success) {
    throw new Error((payload as ApiErrorPayload).message ?? "Failed to load special report");
  }

  return payload.data;
}

function toDocument(report: SummaryResponse, title: string, generatedAt: string): ReportDocument {
  const { from, to, group_by: groupBy } = report.range;

  return {
    title,
    fileName: `special-report-${from}-to-${to}`,
    from,
    to,
    groupBy,
    generatedAt,
    summary: getSummaryItems(report),
    tables: [
      {
        title: "Trend",
        columns: ["Period", "Sell", "Sales Total", "Total Due", "Due Collected", "Total Expenses", "Gross Profit", "Net Profit"],
        rows: report.trend.map((row) => [
          textCell(formatPeriod(row.period, groupBy)),
          unitsCell(row.sale_count),
          moneyCell(row.sales_total),
          moneyCell(row.due_total),
          moneyCell(row.due_collected),
          moneyCell(row.expense_total),
          moneyCell(row.gross_profit),
          moneyCell(row.net_profit),
        ]),
      },
      {
        title: "Stock Changes",
        columns: ["Last Changed", "Product", "Entries", "Restocked", "Sold", "Adjusted", "Net Change"],
        rows: report.stock_changes.map((row) => [
          textCell(row.last_changed_at),
          textCell(row.product_name),
          unitsCell(row.entry_count),
          unitsCell(row.restocked_units),
          unitsCell(row.sold_units),
          unitsCell(row.adjustment_units),
          unitsCell(row.net_change_units),
        ]),
      },
      {
        title: "Expense Breakdown",
        columns: ["Category", "Entries", "Total Amount"],
        rows: report.expense_breakdown.map((row) => [
          textCell(row.category),
          unitsCell(row.expense_count),
          moneyCell(row.total_amount),
        ]),
      },
      {
        title: "Top Due Customers",
        columns: ["Customer", "Phone", "Due"],
        rows: report.top_due_customers.map((row) => [
          textCell(row.name || "No name"),
          textCell(row.phone),
          moneyCell(row.due),
        ]),
      },
    ],
  };
}

export default function SpecialPreviewPage() {
  const t = useT();
  const searchParams = useSearchParams();

  const branchId = searchParams.get("branchId") || "all";
  const { branches } = useBranches();
  const branchName = branches.find((branch) => branch.id === branchId)?.name;
  const reportName = searchParams.get("label") || "Custom Range Report";
  const label = branchName ? `${reportName}, ${branchName}` : reportName;
  const shownLabel = branchName ? `${t(reportName)}, ${branchName}` : t(reportName);
  const from = searchParams.get("from") ?? "";
  const to = searchParams.get("to") ?? "";
  const groupBy = (searchParams.get("groupBy") === "month" ? "month" : "day") as GroupBy;
  const [generatedAt] = useState(() => new Date().toISOString());

  const hasValidRange = isValidRange(from, to);

  const [trendPage, setTrendPage] = useState(1);
  const [stockPage, setStockPage] = useState(1);
  const [expensePage, setExpensePage] = useState(1);
  const [duePage, setDuePage] = useState(1);
  const [trendPageSize, setTrendPageSize] = useState(20);
  const [stockPageSize, setStockPageSize] = useState(20);
  const [expensePageSize, setExpensePageSize] = useState(10);
  const [duePageSize, setDuePageSize] = useState(10);

  const { data, isLoading, error } = useQuery({
    queryKey: ["special-preview-range", from, to, groupBy, branchId],
    queryFn: () => fetchRangeSummary(from, to, groupBy, branchId),
    enabled: hasValidRange,
  });

  const trendPager = useMemo(
    () => paginateRows(data?.trend ?? [], trendPage, trendPageSize),
    [data?.trend, trendPage, trendPageSize],
  );

  const stockPager = useMemo(
    () => paginateRows(data?.stock_changes ?? [], stockPage, stockPageSize),
    [data?.stock_changes, stockPage, stockPageSize],
  );

  const expensePager = useMemo(
    () => paginateRows(data?.expense_breakdown ?? [], expensePage, expensePageSize),
    [data?.expense_breakdown, expensePage, expensePageSize],
  );

  const duePager = useMemo(
    () => paginateRows(data?.top_due_customers ?? [], duePage, duePageSize),
    [data?.top_due_customers, duePage, duePageSize],
  );

  async function exportWith(action: (report: ReportDocument) => Promise<unknown> | unknown) {
    if (!data) {
      toast.error(t("The report is not ready yet"));
      return;
    }

    try {
      await action(toDocument(data, label, generatedAt));
    } catch (exportError) {
      toast.error(t((exportError as Error).message));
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

  if (!hasValidRange) {
    return (
      <Card className="p-6 text-sm text-red-600">
        {t("Invalid report range. Please go back and open the special report again.")}
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-2xl font-semibold text-slate-900">{shownLabel}</h2>
          <p className="text-sm text-slate-500">
            {t("Range: {date} to {date2} | Grouped by: {grouping} | Generated: {date3}", { date: formatDate(from), date2: formatDate(to), grouping: groupBy === "day" ? t("Day") : t("Month"), date3: formatDateTime(generatedAt) })}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={handlePrint}>{t("Print")}</Button>
          <Button variant="secondary" onClick={handleExportPdf}>{t("Export PDF")}</Button>
          <Button variant="secondary" onClick={handleExportExcel}>{t("Export Excel")}</Button>
        </div>
      </div>

      {isLoading ? <Card className="p-5 text-sm text-slate-500">{t("Generating special report...")}</Card> : null}
      {error ? <Card className="p-5 text-sm text-red-600">{t(error.message)}</Card> : null}

      {data ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard title={t("Sell")} value={String(data.summary.sale_count)} accent="blue" />
            <StatCard title={t("Sales Total")} value={formatTaka(data.summary.sales_total)} accent="green" />
            <StatCard title={t("Gross Profit")} value={formatTaka(data.summary.gross_profit)} accent="green" />
            <StatCard title={t("Net Profit")} value={formatTaka(data.summary.net_profit)} accent={data.summary.net_profit >= 0 ? "green" : "red"} />
          </div>

          <Card className="overflow-hidden">
            <div className="border-b border-slate-200 px-4 py-3"><h3 className="text-sm font-semibold text-slate-900">{t("Detailed Summary")}</h3></div>
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-2 text-left">{t("Metric")}</th><th className="px-3 py-2 text-right">{t("Value")}</th></tr></thead>
                <tbody>
                  {getSummaryItems(data).map((item) => (
                    <tr key={item.label} className="border-t border-slate-100">
                      <td className="px-3 py-2">{t(item.label)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{item.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="border-b border-slate-200 px-4 py-3"><h3 className="text-sm font-semibold text-slate-900">{t("Trend")}</h3></div>
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-2 text-left">{t("Period")}</th>
                    <th className="px-3 py-2 text-right">{t("Sell")}</th>
                    <th className="px-3 py-2 text-right">{t("Sales Total")}</th>
                    <th className="px-3 py-2 text-right">{t("Total Due")}</th>
                    <th className="px-3 py-2 text-right">{t("Due Collected")}</th>
                    <th className="px-3 py-2 text-right">{t("Total Expenses")}</th>
                    <th className="px-3 py-2 text-right">{t("Gross Profit")}</th>
                    <th className="px-3 py-2 text-right">{t("Net Profit")}</th>
                  </tr>
                </thead>
                <tbody>
                  {trendPager.rows.length === 0 ? (
                    <tr><td className="px-3 py-8 text-center text-slate-500" colSpan={8}>{t("No trend data.")}</td></tr>
                  ) : (
                    trendPager.rows.map((row) => (
                      <tr key={row.period} className="border-t border-slate-100">
                        <td className="px-3 py-2">{formatPeriod(row.period, groupBy)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{row.sale_count}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatTaka(row.sales_total)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatTaka(row.due_total)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatTaka(row.due_collected)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatTaka(row.expense_total)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatTaka(row.gross_profit)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatTaka(row.net_profit)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-500">
              <span>{t("Showing {count} of {totalCount}", { count: trendPager.rows.length, totalCount: trendPager.totalCount })}</span>
              <div className="flex items-center gap-2">
                <select className="h-8 rounded border border-slate-300 px-2" value={String(trendPageSize)} onChange={(e) => { setTrendPageSize(Number(e.target.value)); setTrendPage(1); }}>
                  <option value="10">10</option><option value="20">20</option><option value="50">50</option>
                </select>
                <Button size="sm" variant="ghost" disabled={trendPager.page <= 1} onClick={() => setTrendPage((p) => Math.max(1, p - 1))}>{t("Previous")}</Button>
                <span>{t("Page {page} of {totalPages}", { page: trendPager.page, totalPages: trendPager.totalPages })}</span>
                <Button size="sm" variant="ghost" disabled={trendPager.page >= trendPager.totalPages} onClick={() => setTrendPage((p) => p + 1)}>{t("Next")}</Button>
              </div>
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="border-b border-slate-200 px-4 py-3"><h3 className="text-sm font-semibold text-slate-900">{t("Stock Changes")}</h3></div>
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-2 text-left">{t("Last Changed")}</th>
                    <th className="px-3 py-2 text-left">{t("Product")}</th>
                    <th className="px-3 py-2 text-right">{t("Entries")}</th>
                    <th className="px-3 py-2 text-right">{t("Restocked")}</th>
                    <th className="px-3 py-2 text-right">{t("Sold")}</th>
                    <th className="px-3 py-2 text-right">{t("Adjusted")}</th>
                    <th className="px-3 py-2 text-right">{t("Net Change")}</th>
                  </tr>
                </thead>
                <tbody>
                  {stockPager.rows.length === 0 ? (
                    <tr><td className="px-3 py-8 text-center text-slate-500" colSpan={7}>{t("No stock change data.")}</td></tr>
                  ) : (
                    stockPager.rows.map((row) => (
                      <tr key={row.id} className="border-t border-slate-100">
                        <td className="px-3 py-2">{row.last_changed_at}</td>
                        <td className="px-3 py-2">{row.product_name}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatUnits(row.entry_count)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatUnits(row.restocked_units)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatUnits(row.sold_units)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatUnits(row.adjustment_units)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatUnits(row.net_change_units)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-500">
              <span>{t("Showing {count} of {totalCount}", { count: stockPager.rows.length, totalCount: stockPager.totalCount })}</span>
              <div className="flex items-center gap-2">
                <select className="h-8 rounded border border-slate-300 px-2" value={String(stockPageSize)} onChange={(e) => { setStockPageSize(Number(e.target.value)); setStockPage(1); }}>
                  <option value="10">10</option><option value="20">20</option><option value="50">50</option>
                </select>
                <Button size="sm" variant="ghost" disabled={stockPager.page <= 1} onClick={() => setStockPage((p) => Math.max(1, p - 1))}>{t("Previous")}</Button>
                <span>{t("Page {page} of {totalPages}", { page: stockPager.page, totalPages: stockPager.totalPages })}</span>
                <Button size="sm" variant="ghost" disabled={stockPager.page >= stockPager.totalPages} onClick={() => setStockPage((p) => p + 1)}>{t("Next")}</Button>
              </div>
            </div>
          </Card>

          <div className="grid gap-4 xl:grid-cols-2">
            <Card className="overflow-hidden">
              <div className="border-b border-slate-200 px-4 py-3"><h3 className="text-sm font-semibold text-slate-900">{t("Expense Breakdown")}</h3></div>
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-2 text-left">{t("Category")}</th><th className="px-3 py-2 text-right">{t("Entries")}</th><th className="px-3 py-2 text-right">{t("Total Amount")}</th></tr></thead>
                  <tbody>
                    {expensePager.rows.length === 0 ? (
                      <tr><td className="px-3 py-6 text-center text-slate-500" colSpan={3}>{t("No expense data.")}</td></tr>
                    ) : (
                      expensePager.rows.map((row) => (
                        <tr key={row.category} className="border-t border-slate-100">
                          <td className="px-3 py-2">{t(row.category)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{row.expense_count}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{formatTaka(row.total_amount)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-500">
                <span>{t("Showing {count} of {totalCount}", { count: expensePager.rows.length, totalCount: expensePager.totalCount })}</span>
                <div className="flex items-center gap-2">
                  <select className="h-8 rounded border border-slate-300 px-2" value={String(expensePageSize)} onChange={(e) => { setExpensePageSize(Number(e.target.value)); setExpensePage(1); }}>
                    <option value="5">5</option><option value="10">10</option><option value="20">20</option>
                  </select>
                  <Button size="sm" variant="ghost" disabled={expensePager.page <= 1} onClick={() => setExpensePage((p) => Math.max(1, p - 1))}>{t("Previous")}</Button>
                  <span>{t("Page {page} of {totalPages}", { page: expensePager.page, totalPages: expensePager.totalPages })}</span>
                  <Button size="sm" variant="ghost" disabled={expensePager.page >= expensePager.totalPages} onClick={() => setExpensePage((p) => p + 1)}>{t("Next")}</Button>
                </div>
              </div>
            </Card>

            <Card className="overflow-hidden">
              <div className="border-b border-slate-200 px-4 py-3"><h3 className="text-sm font-semibold text-slate-900">{t("Top Due Customers")}</h3></div>
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-2 text-left">{t("Customer")}</th><th className="px-3 py-2 text-left">{t("Phone")}</th><th className="px-3 py-2 text-right">{t("Due")}</th></tr></thead>
                  <tbody>
                    {duePager.rows.length === 0 ? (
                      <tr><td className="px-3 py-6 text-center text-slate-500" colSpan={3}>{t("No due customer data.")}</td></tr>
                    ) : (
                      duePager.rows.map((row) => (
                        <tr key={row.id} className="border-t border-slate-100">
                          <td className="px-3 py-2">{row.name || t("Walk-in")}</td>
                          <td className="px-3 py-2">{row.phone}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{formatTaka(row.due)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-500">
                <span>{t("Showing {count} of {totalCount}", { count: duePager.rows.length, totalCount: duePager.totalCount })}</span>
                <div className="flex items-center gap-2">
                  <select className="h-8 rounded border border-slate-300 px-2" value={String(duePageSize)} onChange={(e) => { setDuePageSize(Number(e.target.value)); setDuePage(1); }}>
                    <option value="5">5</option><option value="10">10</option><option value="20">20</option>
                  </select>
                  <Button size="sm" variant="ghost" disabled={duePager.page <= 1} onClick={() => setDuePage((p) => Math.max(1, p - 1))}>{t("Previous")}</Button>
                  <span>{t("Page {page} of {totalPages}", { page: duePager.page, totalPages: duePager.totalPages })}</span>
                  <Button size="sm" variant="ghost" disabled={duePager.page >= duePager.totalPages} onClick={() => setDuePage((p) => p + 1)}>{t("Next")}</Button>
                </div>
              </div>
            </Card>
          </div>
        </>
      ) : null}
    </div>
  );
}

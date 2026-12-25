"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import toast from "react-hot-toast";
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

async function fetchRangeSummary(from: string, to: string, groupBy: GroupBy) {
  const params = new URLSearchParams({ from, to, groupBy });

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
  const searchParams = useSearchParams();

  const label = searchParams.get("label") || "Custom Range Report";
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
    queryKey: ["special-preview-range", from, to, groupBy],
    queryFn: () => fetchRangeSummary(from, to, groupBy),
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
      toast.error("The report is not ready yet");
      return;
    }

    try {
      await action(toDocument(data, label, generatedAt));
    } catch (exportError) {
      toast.error((exportError as Error).message);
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
        toast("This report has Bangla text. Choose “Save as PDF” in the print window", { duration: 8000 });
      }
    });
  }

  function handleExportExcel() {
    void exportWith(exportReportExcel);
  }

  if (!hasValidRange) {
    return (
      <Card className="p-6 text-sm text-red-600">
        Invalid report range. Please go back and open the special report again.
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-2xl font-semibold text-slate-900">{label}</h2>
          <p className="text-sm text-slate-500">
            Range: {formatDate(from)} to {formatDate(to)} | Group by: {groupBy} | Generated: {formatDateTime(generatedAt)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={handlePrint}>Print</Button>
          <Button variant="secondary" onClick={handleExportPdf}>Export PDF</Button>
          <Button variant="secondary" onClick={handleExportExcel}>Export Excel</Button>
        </div>
      </div>

      {isLoading ? <Card className="p-5 text-sm text-slate-500">Generating special report...</Card> : null}
      {error ? <Card className="p-5 text-sm text-red-600">{error.message}</Card> : null}

      {data ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard title="Sell" value={String(data.summary.sale_count)} accent="blue" />
            <StatCard title="Sales Total" value={formatTaka(data.summary.sales_total)} accent="green" />
            <StatCard title="Gross Profit" value={formatTaka(data.summary.gross_profit)} accent="green" />
            <StatCard title="Net Profit" value={formatTaka(data.summary.net_profit)} accent={data.summary.net_profit >= 0 ? "green" : "red"} />
          </div>

          <Card className="overflow-hidden">
            <div className="border-b border-slate-200 px-4 py-3"><h3 className="text-sm font-semibold text-slate-900">Detailed Summary</h3></div>
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-2 text-left">Metric</th><th className="px-3 py-2 text-right">Value</th></tr></thead>
                <tbody>
                  {getSummaryItems(data).map((item) => (
                    <tr key={item.label} className="border-t border-slate-100">
                      <td className="px-3 py-2">{item.label}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{item.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="border-b border-slate-200 px-4 py-3"><h3 className="text-sm font-semibold text-slate-900">Trend</h3></div>
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-2 text-left">Period</th>
                    <th className="px-3 py-2 text-right">Sell</th>
                    <th className="px-3 py-2 text-right">Sales Total</th>
                    <th className="px-3 py-2 text-right">Total Due</th>
                    <th className="px-3 py-2 text-right">Due Collected</th>
                    <th className="px-3 py-2 text-right">Total Expenses</th>
                    <th className="px-3 py-2 text-right">Gross Profit</th>
                    <th className="px-3 py-2 text-right">Net Profit</th>
                  </tr>
                </thead>
                <tbody>
                  {trendPager.rows.length === 0 ? (
                    <tr><td className="px-3 py-8 text-center text-slate-500" colSpan={8}>No trend data.</td></tr>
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
              <span>Showing {trendPager.rows.length} of {trendPager.totalCount}</span>
              <div className="flex items-center gap-2">
                <select className="h-8 rounded border border-slate-300 px-2" value={String(trendPageSize)} onChange={(e) => { setTrendPageSize(Number(e.target.value)); setTrendPage(1); }}>
                  <option value="10">10</option><option value="20">20</option><option value="50">50</option>
                </select>
                <Button size="sm" variant="ghost" disabled={trendPager.page <= 1} onClick={() => setTrendPage((p) => Math.max(1, p - 1))}>Previous</Button>
                <span>Page {trendPager.page} of {trendPager.totalPages}</span>
                <Button size="sm" variant="ghost" disabled={trendPager.page >= trendPager.totalPages} onClick={() => setTrendPage((p) => p + 1)}>Next</Button>
              </div>
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="border-b border-slate-200 px-4 py-3"><h3 className="text-sm font-semibold text-slate-900">Stock Changes</h3></div>
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-2 text-left">Last Changed</th>
                    <th className="px-3 py-2 text-left">Product</th>
                    <th className="px-3 py-2 text-right">Entries</th>
                    <th className="px-3 py-2 text-right">Restocked</th>
                    <th className="px-3 py-2 text-right">Sold</th>
                    <th className="px-3 py-2 text-right">Adjusted</th>
                    <th className="px-3 py-2 text-right">Net Change</th>
                  </tr>
                </thead>
                <tbody>
                  {stockPager.rows.length === 0 ? (
                    <tr><td className="px-3 py-8 text-center text-slate-500" colSpan={7}>No stock change data.</td></tr>
                  ) : (
                    stockPager.rows.map((row) => (
                      <tr key={row.id} className="border-t border-slate-100">
                        <td className="px-3 py-2">{row.last_changed_at}</td>
                        <td className="px-3 py-2">{row.product_name}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{row.entry_count}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{row.restocked_units}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{row.sold_units}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{row.adjustment_units}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{row.net_change_units}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-500">
              <span>Showing {stockPager.rows.length} of {stockPager.totalCount}</span>
              <div className="flex items-center gap-2">
                <select className="h-8 rounded border border-slate-300 px-2" value={String(stockPageSize)} onChange={(e) => { setStockPageSize(Number(e.target.value)); setStockPage(1); }}>
                  <option value="10">10</option><option value="20">20</option><option value="50">50</option>
                </select>
                <Button size="sm" variant="ghost" disabled={stockPager.page <= 1} onClick={() => setStockPage((p) => Math.max(1, p - 1))}>Previous</Button>
                <span>Page {stockPager.page} of {stockPager.totalPages}</span>
                <Button size="sm" variant="ghost" disabled={stockPager.page >= stockPager.totalPages} onClick={() => setStockPage((p) => p + 1)}>Next</Button>
              </div>
            </div>
          </Card>

          <div className="grid gap-4 xl:grid-cols-2">
            <Card className="overflow-hidden">
              <div className="border-b border-slate-200 px-4 py-3"><h3 className="text-sm font-semibold text-slate-900">Expense Breakdown</h3></div>
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-2 text-left">Category</th><th className="px-3 py-2 text-right">Entries</th><th className="px-3 py-2 text-right">Total Amount</th></tr></thead>
                  <tbody>
                    {expensePager.rows.length === 0 ? (
                      <tr><td className="px-3 py-6 text-center text-slate-500" colSpan={3}>No expense data.</td></tr>
                    ) : (
                      expensePager.rows.map((row) => (
                        <tr key={row.category} className="border-t border-slate-100">
                          <td className="px-3 py-2">{row.category}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{row.expense_count}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{formatTaka(row.total_amount)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-500">
                <span>Showing {expensePager.rows.length} of {expensePager.totalCount}</span>
                <div className="flex items-center gap-2">
                  <select className="h-8 rounded border border-slate-300 px-2" value={String(expensePageSize)} onChange={(e) => { setExpensePageSize(Number(e.target.value)); setExpensePage(1); }}>
                    <option value="5">5</option><option value="10">10</option><option value="20">20</option>
                  </select>
                  <Button size="sm" variant="ghost" disabled={expensePager.page <= 1} onClick={() => setExpensePage((p) => Math.max(1, p - 1))}>Previous</Button>
                  <span>Page {expensePager.page} of {expensePager.totalPages}</span>
                  <Button size="sm" variant="ghost" disabled={expensePager.page >= expensePager.totalPages} onClick={() => setExpensePage((p) => p + 1)}>Next</Button>
                </div>
              </div>
            </Card>

            <Card className="overflow-hidden">
              <div className="border-b border-slate-200 px-4 py-3"><h3 className="text-sm font-semibold text-slate-900">Top Due Customers</h3></div>
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-2 text-left">Customer</th><th className="px-3 py-2 text-left">Phone</th><th className="px-3 py-2 text-right">Due</th></tr></thead>
                  <tbody>
                    {duePager.rows.length === 0 ? (
                      <tr><td className="px-3 py-6 text-center text-slate-500" colSpan={3}>No due customer data.</td></tr>
                    ) : (
                      duePager.rows.map((row) => (
                        <tr key={row.id} className="border-t border-slate-100">
                          <td className="px-3 py-2">{row.name || "Walk-in"}</td>
                          <td className="px-3 py-2">{row.phone}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{formatTaka(row.due)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-500">
                <span>Showing {duePager.rows.length} of {duePager.totalCount}</span>
                <div className="flex items-center gap-2">
                  <select className="h-8 rounded border border-slate-300 px-2" value={String(duePageSize)} onChange={(e) => { setDuePageSize(Number(e.target.value)); setDuePage(1); }}>
                    <option value="5">5</option><option value="10">10</option><option value="20">20</option>
                  </select>
                  <Button size="sm" variant="ghost" disabled={duePager.page <= 1} onClick={() => setDuePage((p) => Math.max(1, p - 1))}>Previous</Button>
                  <span>Page {duePager.page} of {duePager.totalPages}</span>
                  <Button size="sm" variant="ghost" disabled={duePager.page >= duePager.totalPages} onClick={() => setDuePage((p) => p + 1)}>Next</Button>
                </div>
              </div>
            </Card>
          </div>
        </>
      ) : null}
    </div>
  );
}

"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Calendar,
  CreditCard,
  DollarSign,
  Package,
  RotateCcw,
  TrendingUp,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { StatCard } from "@/components/ui/StatCard";
import { formatTaka } from "@/lib/utils";

type TrendPoint = {
  period: string;
  sale_count: number;
  sales_total: number;
  due_total: number;
  due_collected: number;
  expense_total: number;
  gross_profit: number;
  net_profit: number;
};

type ReportsOverviewResponse = {
  generated_at: string;
  outstanding_due: number;
  daily_summary: TrendPoint;
  monthly_summary: TrendPoint;
  daily_trend: TrendPoint[];
  monthly_trend: TrendPoint[];
  meta: {
    day_window: number;
    month_window: number;
  };
};

type GroupBy = "day" | "month";
type MetricKey = "sales_total" | "due_total" | "expense_total" | "net_profit";
type ProductSortBy = "profit" | "margin";

type RangeResponse = {
  range: {
    from: string;
    to: string;
    group_by: GroupBy;
  };
  summary: {
    sale_count: number;
    sales_total: number;
    due_total: number;
    due_collected: number;
    expense_total: number;
    gross_profit: number;
    net_profit: number;
    outstanding_due: number;
  };
  trend: TrendPoint[];
  inventory?: {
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
  meta: {
    points: number;
  };
};

type ProductProfitRow = {
  rank: number;
  product_id: string;
  product_name: string;
  total_quantity: number;
  sales_total: number;
  cost_total: number;
  gross_profit: number;
  margin_percent: number;
};

type ProductProfitResponse = {
  range: {
    from: string;
    to: string;
  };
  sort_by: ProductSortBy;
  products: ProductProfitRow[];
  meta: {
    count: number;
    limit: number;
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

const metricOptions: Array<{ key: MetricKey; label: string; color: string; fill: string }> = [
  { key: "sales_total", label: "Sales Revenue", color: "#0f172a", fill: "#f1f5f9" },
  { key: "net_profit", label: "Net Profit", color: "#059669", fill: "#ecfdf5" },
  { key: "due_total", label: "Receivables (Due)", color: "#d97706", fill: "#fffbeb" },
  { key: "expense_total", label: "Expenses", color: "#e11d48", fill: "#fff1f2" },
];

function formatInputDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function buildDefaultDateRange() {
  const end = new Date();
  const start = new Date(end);
  start.setDate(end.getDate() - 29);

  return {
    from: formatInputDate(start),
    to: formatInputDate(end),
  };
}

async function fetchReportsOverview() {
  const res = await fetch("/api/reports/overview", { cache: "no-store" });
  const payload = (await res.json()) as ApiSuccess<ReportsOverviewResponse> | ApiErrorPayload;
  if (!res.ok || !payload.success) throw new Error((payload as ApiErrorPayload).message ?? "Failed to load overview");
  return payload.data;
}

async function fetchRangeReports(from: string, to: string, groupBy: GroupBy) {
  const params = new URLSearchParams({ from, to, group_by: groupBy });
  const res = await fetch(`/api/reports/range?${params.toString()}`, { cache: "no-store" });
  const payload = (await res.json()) as ApiSuccess<RangeResponse> | ApiErrorPayload;
  if (!res.ok || !payload.success) throw new Error((payload as ApiErrorPayload).message ?? "Failed to load range reports");
  return payload.data;
}

async function fetchProductProfitReport(from: string, to: string, sortBy: ProductSortBy, limit: number) {
  const params = new URLSearchParams({ from, to, sort_by: sortBy, limit: String(limit) });
  const res = await fetch(`/api/reports/products?${params.toString()}`, { cache: "no-store" });
  const payload = (await res.json()) as ApiSuccess<ProductProfitResponse> | ApiErrorPayload;
  if (!res.ok || !payload.success) throw new Error((payload as ApiErrorPayload).message ?? "Failed to load product report");
  return payload.data;
}

function formatCompactMoney(value: number) {
  return new Intl.NumberFormat("en-BD", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
}

function formatDayLabel(dayKey: string) {
  const date = new Date(`${dayKey}T00:00:00Z`);
  return new Intl.DateTimeFormat("en-BD", {
    month: "short",
    day: "2-digit",
  }).format(date);
}

function formatMonthLabel(monthKey: string) {
  const date = new Date(`${monthKey}-01T00:00:00Z`);
  return new Intl.DateTimeFormat("en-BD", {
    month: "short",
    year: "2-digit",
  }).format(date);
}

function formatRangeLabel(period: string, groupBy: GroupBy) {
  return groupBy === "day" ? formatDayLabel(period) : formatMonthLabel(period);
}

function validateDateInput(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function toNumber(value: unknown) {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function toPercent(numerator: number, denominator: number) {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return null;
  return (numerator / denominator) * 100;
}

function formatPercent(value: number | null) {
  if (value === null || !Number.isFinite(value)) return "N/A";
  return `${value.toFixed(1)}%`;
}

function calculateWindowGrowth(points: TrendPoint[], key: MetricKey, windowSize = 7) {
  if (points.length < windowSize * 2) return null;
  const current = points.slice(-windowSize).reduce((sum, point) => sum + toNumber(point[key]), 0);
  const previous = points.slice(-windowSize * 2, -windowSize).reduce((sum, point) => sum + toNumber(point[key]), 0);
  if (previous === 0) return current > 0 ? 100 : 0;
  return ((current - previous) / Math.abs(previous)) * 100;
}

export default function AnalyticsPage() {
  const defaults = useMemo(() => buildDefaultDateRange(), []);

  const [fromDate, setFromDate] = useState(defaults.from);
  const [toDate, setToDate] = useState(defaults.to);
  const [groupBy, setGroupBy] = useState<GroupBy>("day");
  const [productSortBy, setProductSortBy] = useState<ProductSortBy>("profit");
  const [productLimit, setProductLimit] = useState(12);

  const [dailyMetric, setDailyMetric] = useState<MetricKey>("sales_total");
  const [monthlyMetric, setMonthlyMetric] = useState<MetricKey>("net_profit");
  const [rangeMetric, setRangeMetric] = useState<MetricKey>("net_profit");
  const [isChartClientReady, setIsChartClientReady] = useState(false);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setIsChartClientReady(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const isCustomRangeValid = useMemo(
    () => validateDateInput(fromDate) && validateDateInput(toDate) && fromDate <= toDate,
    [fromDate, toDate],
  );

  const { data: overviewData, isLoading: overviewLoading, isError: overviewError } = useQuery({
    queryKey: ["analytics-overview"],
    queryFn: fetchReportsOverview,
  });

  const { data: rangeData, isLoading: rangeLoading, isError: rangeError } = useQuery({
    queryKey: ["analytics-range", fromDate, toDate, groupBy],
    queryFn: () => fetchRangeReports(fromDate, toDate, groupBy),
    enabled: isCustomRangeValid,
  });

  const { data: productData, isLoading: productsLoading, isError: productsError } = useQuery({
    queryKey: ["analytics-products", fromDate, toDate, productSortBy, productLimit],
    queryFn: () => fetchProductProfitReport(fromDate, toDate, productSortBy, productLimit),
    enabled: isCustomRangeValid,
  });

  const dailyChartData = useMemo(
    () => (overviewData?.daily_trend ?? []).map((point) => ({ ...point, label: formatDayLabel(point.period) })),
    [overviewData],
  );

  const monthlyChartData = useMemo(
    () => (overviewData?.monthly_trend ?? []).map((point) => ({ ...point, label: formatMonthLabel(point.period) })),
    [overviewData],
  );

  const rangeChartData = useMemo(
    () => (rangeData?.trend ?? []).map((point) => ({ ...point, label: formatRangeLabel(point.period, groupBy) })),
    [groupBy, rangeData],
  );

  const selectedDailyMetric = metricOptions.find((item) => item.key === dailyMetric) ?? metricOptions[0];
  const selectedMonthlyMetric = metricOptions.find((item) => item.key === monthlyMetric) ?? metricOptions[0];
  const selectedRangeMetric = metricOptions.find((item) => item.key === rangeMetric) ?? metricOptions[0];

  const weeklySalesGrowth = useMemo(
    () => calculateWindowGrowth(overviewData?.daily_trend ?? [], "sales_total", 7),
    [overviewData],
  );

  const weeklyProfitGrowth = useMemo(
    () => calculateWindowGrowth(overviewData?.daily_trend ?? [], "net_profit", 7),
    [overviewData],
  );

  const monthlyCollectionEfficiency = useMemo(() => {
    if (!overviewData) return null;
    const dueCollected = toNumber(overviewData.monthly_summary.due_collected);
    const dueCreated = toNumber(overviewData.monthly_summary.due_total);
    return toPercent(dueCollected, dueCollected + dueCreated);
  }, [overviewData]);

  const monthlyExpenseRatio = useMemo(() => {
    if (!overviewData) return null;
    const expenses = toNumber(overviewData.monthly_summary.expense_total);
    const sales = toNumber(overviewData.monthly_summary.sales_total);
    return toPercent(expenses, sales);
  }, [overviewData]);

  const monthlyNetMargin = useMemo(() => {
    if (!overviewData) return null;
    const netProfit = toNumber(overviewData.monthly_summary.net_profit);
    const sales = toNumber(overviewData.monthly_summary.sales_total);
    return toPercent(netProfit, sales);
  }, [overviewData]);

  const inventoryRisk = useMemo(() => {
    const snapshot = rangeData?.inventory?.snapshot;
    if (!snapshot || snapshot.total_products <= 0) return null;
    const atRisk = snapshot.low_stock_count + snapshot.out_of_stock_count;
    return toPercent(atRisk, snapshot.total_products);
  }, [rangeData]);

  return (
    <div className="space-y-6">
      {/* Date Range & Controls Filter Bar */}
      <Card className="p-4">
        <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 items-end">
          <div>
            <label className="block text-xs font-medium text-slate-700">From Date</label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-2.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">To Date</label>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-2.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Trend Grouping</label>
            <select
              value={groupBy}
              onChange={(e) => setGroupBy(e.target.value as GroupBy)}
              className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-2.5 text-xs text-slate-700 focus:border-slate-900 focus:outline-none"
            >
              <option value="day">By Day</option>
              <option value="month">By Month</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Product Ranking</label>
            <select
              value={productSortBy}
              onChange={(e) => setProductSortBy(e.target.value as ProductSortBy)}
              className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-2.5 text-xs text-slate-700 focus:border-slate-900 focus:outline-none"
            >
              <option value="profit">Top by Gross Profit</option>
              <option value="margin">Top by Profit Margin %</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Display Limit</label>
            <select
              value={String(productLimit)}
              onChange={(e) => setProductLimit(Number(e.target.value))}
              className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-2.5 text-xs text-slate-700 focus:border-slate-900 focus:outline-none"
            >
              <option value="10">Top 10 items</option>
              <option value="20">Top 20 items</option>
              <option value="30">Top 30 items</option>
              <option value="50">Top 50 items</option>
            </select>
          </div>

          <div>
            <Button
              size="sm"
              variant="secondary"
              className="h-9 w-full border-slate-200 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 shadow-2xs"
              onClick={() => {
                const fallback = buildDefaultDateRange();
                setFromDate(fallback.from);
                setToDate(fallback.to);
                setGroupBy("day");
                setProductSortBy("profit");
                setProductLimit(12);
              }}
            >
              <RotateCcw size={13} />
              Reset Filters
            </Button>
          </div>
        </div>
      </Card>

      {overviewData ? (
        <>
          {/* Core Business Health Metrics */}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              title="Monthly Sales"
              value={formatTaka(overviewData.monthly_summary.sales_total)}
              accent="blue"
              icon={<DollarSign size={15} />}
              hint="Gross revenue this month"
            />
            <StatCard
              title="Monthly Net Profit"
              value={formatTaka(overviewData.monthly_summary.net_profit)}
              accent={overviewData.monthly_summary.net_profit >= 0 ? "green" : "red"}
              icon={<TrendingUp size={15} />}
              hint="Real profit after expenses"
            />
            <StatCard
              title="Outstanding Due"
              value={formatTaka(overviewData.outstanding_due)}
              accent={overviewData.outstanding_due > 0 ? "orange" : "slate"}
              icon={<CreditCard size={15} />}
              hint="Pending customer debt"
            />
            <StatCard
              title="Due Recovery Ratio"
              value={formatPercent(monthlyCollectionEfficiency)}
              accent="green"
              icon={<Activity size={15} />}
              hint="Collected vs credit issued"
            />
          </div>

          {/* Business Velocity Ratio Cards */}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Card className="p-4">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Weekly Sales Growth
              </span>
              <p className="mt-1 text-xl font-bold tracking-tight text-slate-900 font-mono">
                {formatPercent(weeklySalesGrowth)}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">Last 7d vs prior 7d</p>
            </Card>

            <Card className="p-4">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Weekly Profit Growth
              </span>
              <p className="mt-1 text-xl font-bold tracking-tight text-emerald-600 font-mono">
                {formatPercent(weeklyProfitGrowth)}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">Net margin momentum</p>
            </Card>

            <Card className="p-4">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Expense Ratio
              </span>
              <p className="mt-1 text-xl font-bold tracking-tight text-rose-600 font-mono">
                {formatPercent(monthlyExpenseRatio)}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">Expenses / Total Sales</p>
            </Card>

            <Card className="p-4">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Monthly Net Margin
              </span>
              <p className="mt-1 text-xl font-bold tracking-tight text-emerald-600 font-mono">
                {formatPercent(monthlyNetMargin)}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">Net profit / Gross revenue</p>
            </Card>
          </div>

          {/* Interactive Trajectory Charts */}
          <div className="grid gap-6 xl:grid-cols-2">
            {/* Daily Trend Chart */}
            <Card className="p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-900">
                    Daily Trajectory (Last {overviewData.meta.day_window} Days)
                  </h4>
                </div>
                <div className="flex flex-wrap gap-1">
                  {metricOptions.map((opt) => (
                    <button
                      key={opt.key}
                      onClick={() => setDailyMetric(opt.key)}
                      className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                        dailyMetric === opt.key
                          ? "bg-slate-900 text-white"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="h-64 min-w-0">
                {isChartClientReady ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={dailyChartData} margin={{ top: 8, right: 8, left: -10, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                      <XAxis dataKey="label" tick={{ fill: "#94a3b8", fontSize: 11 }} />
                      <YAxis
                        tick={{ fill: "#94a3b8", fontSize: 11 }}
                        tickFormatter={(v: number) => formatCompactMoney(v)}
                      />
                      <Tooltip
                        formatter={(val) => [formatTaka(Number(val ?? 0)), selectedDailyMetric.label]}
                      />
                      <Area
                        type="monotone"
                        dataKey={selectedDailyMetric.key}
                        stroke={selectedDailyMetric.color}
                        fill={selectedDailyMetric.fill}
                        strokeWidth={2}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : null}
              </div>
            </Card>

            {/* Monthly Trend Chart */}
            <Card className="p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-900">
                    Monthly Trajectory (Last {overviewData.meta.month_window} Months)
                  </h4>
                </div>
                <div className="flex flex-wrap gap-1">
                  {metricOptions.map((opt) => (
                    <button
                      key={opt.key}
                      onClick={() => setMonthlyMetric(opt.key)}
                      className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                        monthlyMetric === opt.key
                          ? "bg-slate-900 text-white"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="h-64 min-w-0">
                {isChartClientReady ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={monthlyChartData} margin={{ top: 8, right: 8, left: -10, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                      <XAxis dataKey="label" tick={{ fill: "#94a3b8", fontSize: 11 }} />
                      <YAxis
                        tick={{ fill: "#94a3b8", fontSize: 11 }}
                        tickFormatter={(v: number) => formatCompactMoney(v)}
                      />
                      <Tooltip
                        formatter={(val) => [formatTaka(Number(val ?? 0)), selectedMonthlyMetric.label]}
                      />
                      <Area
                        type="monotone"
                        dataKey={selectedMonthlyMetric.key}
                        stroke={selectedMonthlyMetric.color}
                        fill={selectedMonthlyMetric.fill}
                        strokeWidth={2}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : null}
              </div>
            </Card>
          </div>

          {/* Product Profitability Grid */}
          <Card className="overflow-hidden">
            <div className="border-b border-slate-100 p-4 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold tracking-tight text-slate-900">
                  Product Profit Leaderboard
                </h3>
                <p className="text-xs text-slate-500">
                  Top performing revenue generating catalog items for selected date range
                </p>
              </div>
              <Badge variant="blue">{productData?.products.length ?? 0} Products Ranked</Badge>
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-full text-xs">
                <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-100">
                  <tr>
                    <th className="p-3 text-left">Rank</th>
                    <th className="p-3 text-left">Product</th>
                    <th className="p-3 text-right">Units Sold</th>
                    <th className="p-3 text-right">Total Revenue</th>
                    <th className="p-3 text-right">Cost</th>
                    <th className="p-3 text-right">Gross Profit</th>
                    <th className="p-3 text-right">Margin %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {productsLoading ? (
                    <tr>
                      <td colSpan={7} className="p-8 text-center text-slate-400">
                        Calculating product profit metrics...
                      </td>
                    </tr>
                  ) : productData?.products.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-8 text-center text-slate-400">
                        No product transactions found in this period.
                      </td>
                    </tr>
                  ) : (
                    productData?.products.map((item) => (
                      <tr key={item.product_id} className="hover:bg-slate-50/60 transition-colors">
                        <td className="p-3 font-bold text-slate-400">#{item.rank}</td>
                        <td className="p-3 font-semibold text-slate-900">{item.product_name}</td>
                        <td className="p-3 text-right font-mono tabular-nums text-slate-700">
                          {item.total_quantity}
                        </td>
                        <td className="p-3 text-right font-bold text-slate-900 tabular-nums">
                          {formatTaka(item.sales_total)}
                        </td>
                        <td className="p-3 text-right tabular-nums text-slate-500">
                          {formatTaka(item.cost_total)}
                        </td>
                        <td
                          className={`p-3 text-right font-bold tabular-nums ${
                            item.gross_profit >= 0 ? "text-emerald-600" : "text-rose-600"
                          }`}
                        >
                          {formatTaka(item.gross_profit)}
                        </td>
                        <td className="p-3 text-right font-mono font-bold text-emerald-600 tabular-nums">
                          {item.margin_percent.toFixed(1)}%
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      ) : null}
    </div>
  );
}

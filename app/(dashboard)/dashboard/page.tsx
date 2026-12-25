import Link from "next/link";
import type { RowDataPacket } from "mysql2/promise";
import { AlertTriangle, ArrowRight, Package, ShoppingBag, Users } from "lucide-react";
import { getT, titled } from "@/lib/server/language";
import { DashboardShortcuts } from "@/components/dashboard/DashboardShortcuts";
import { StockWarnings } from "@/components/dashboard/StockWarnings";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { StatCard } from "@/components/ui/StatCard";
import { dbQuery } from "@/lib/server/db";
import { businessToday, parseBusinessRange } from "@/lib/server/business-time";
import { guardModulePage } from "@/lib/server/page-guards";
import { BRANCH_STOCK_JOIN } from "@/lib/server/products";
import { getUserPermissionMap } from "@/lib/server/permissions";
import { getSiteSettingsForDisplay } from "@/lib/server/site-settings";
import type { Translate } from "@/lib/i18n/translate";
import { formatQuantity } from "@/lib/quantity";
import { formatDateTime, formatTaka } from "@/lib/utils";

interface NumberRow extends RowDataPacket {
  value: string | number;
}

interface RecentSaleRow extends RowDataPacket {
  id: number;
  customer_name: string | null;
  customer_phone: string | null;
  total: string;
  due: string;
  created_at: Date;
  item_count: number;
  total_quantity: number;
}

interface LowStockRow extends RowDataPacket {
  id: string;
  name: string;
  sku: string;
  unit: string;
  stock: number;
  min_stock: number;
}

interface ProductVelocityRow extends RowDataPacket {
  id: string;
  name: string;
  unit: string;
  stock: number;
  min_stock: number;
  qty_30d: string;
}

type VelocityRisk = "critical" | "high" | "medium" | "safe";

type ProductVelocityView = {
  id: string;
  name: string;
  unit: string;
  stock: number;
  minStock: number;
  qty30d: number;
  dailyVelocity: number;
  daysToStockout: number | null;
  risk: VelocityRisk;
};

type DashboardData = {
  todaySalesCount: number;
  activeProductsCount: number;
  activeCustomersCount: number;
  lowStockCount: number;
  outOfStockCount: number;
  newCustomers30dCount: number;
  recentSales: RecentSaleRow[];
  lowStockAlertProducts: LowStockRow[];
  outOfStockAlertProducts: LowStockRow[];
  productVelocity: ProductVelocityView[];
};

function toNumber(value: unknown) {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function toFixedNumber(value: number, digits = 2) {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function getVelocityRisk(stock: number, minStock: number, daysToStockout: number | null): VelocityRisk {
  if (stock <= 0) {
    return "critical";
  }

  if (daysToStockout !== null && daysToStockout <= 3) {
    return "critical";
  }

  if (daysToStockout !== null && daysToStockout <= 7) {
    return "high";
  }

  if (daysToStockout !== null && daysToStockout <= 14) {
    return "medium";
  }

  if (stock <= minStock) {
    return "medium";
  }

  return "safe";
}

function velocityRiskBadge(risk: VelocityRisk, t: Translate) {
  if (risk === "critical") {
    return (
      <Badge variant="danger" size="sm" dot>
        {t("Critical")}
      </Badge>
    );
  }
  if (risk === "high") {
    return (
      <Badge variant="warning" size="sm" dot>
        {t("High Risk")}
      </Badge>
    );
  }
  if (risk === "medium") {
    return (
      <Badge variant="info" size="sm">
        {t("Moderate")}
      </Badge>
    );
  }
  return (
    <Badge variant="success" size="sm">
      {t("Stable")}
    </Badge>
  );
}

async function getDashboardData(timezone: string, branchId: string): Promise<DashboardData> {
  const todayKey = businessToday(timezone);
  const today = parseBusinessRange(new URLSearchParams({ from: todayKey, to: todayKey }), timezone);

  const [
    todaySalesRows,
    activeProductsRows,
    activeCustomersRows,
    lowStockRows,
    outOfStockRows,
    newCustomersRows,
    recentSales,
    lowStockAlertProducts,
    outOfStockAlertProducts,
    productVelocityRows,
  ] = await Promise.all([
    dbQuery<NumberRow[]>(
      `SELECT COUNT(*) AS value
       FROM sales
       WHERE created_at >= ? AND created_at < ? AND branch_id = ?`,
      [today.start, today.end, branchId],
    ),
    dbQuery<NumberRow[]>(
      `SELECT COUNT(*) AS value
       FROM products
       WHERE is_active = 1`,
    ),
    dbQuery<NumberRow[]>(
      `SELECT COUNT(*) AS value
       FROM customers
       WHERE is_active = 1`,
    ),
    dbQuery<NumberRow[]>(
      `SELECT COUNT(*) AS value
       FROM products p
       ${BRANCH_STOCK_JOIN}
       WHERE p.is_active = 1
         AND bs.stock > 0
         AND bs.stock <= p.min_stock`,
      [branchId],
    ),
    dbQuery<NumberRow[]>(
      `SELECT COUNT(*) AS value
       FROM products p
       ${BRANCH_STOCK_JOIN}
       WHERE p.is_active = 1
         AND COALESCE(bs.stock, 0) <= 0`,
      [branchId],
    ),
    dbQuery<NumberRow[]>(
      `SELECT COUNT(*) AS value
       FROM customers
       WHERE is_active = 1
         AND created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)`,
    ),
    dbQuery<RecentSaleRow[]>(
      `SELECT
         s.id,
         s.customer_name,
         s.customer_phone,
         s.total,
         s.due,
         s.created_at,
         COALESCE(si.item_count, 0) AS item_count,
         COALESCE(si.total_quantity, 0) AS total_quantity
       FROM sales s
       LEFT JOIN (
         SELECT
           sale_id,
           COALESCE(SUM(CASE WHEN quantity > 0 THEN 1 ELSE 0 END), 0) AS item_count,
           COALESCE(SUM(quantity), 0) AS total_quantity
         FROM sale_items
         GROUP BY sale_id
       ) si ON si.sale_id = s.id
       WHERE s.branch_id = ?
       ORDER BY s.created_at DESC
       LIMIT 8`,
      [branchId],
    ),
    dbQuery<LowStockRow[]>(
      `SELECT p.id, p.name, p.sku, p.unit, bs.stock, p.min_stock
       FROM products p
       ${BRANCH_STOCK_JOIN}
       WHERE p.is_active = 1
         AND bs.stock > 0
         AND bs.stock <= p.min_stock
       ORDER BY bs.stock ASC, p.min_stock DESC, p.name ASC
       LIMIT 50`,
      [branchId],
    ),
    dbQuery<LowStockRow[]>(
      `SELECT p.id, p.name, p.sku, p.unit, COALESCE(bs.stock, 0) AS stock, p.min_stock
       FROM products p
       ${BRANCH_STOCK_JOIN}
       WHERE p.is_active = 1
         AND COALESCE(bs.stock, 0) <= 0
       ORDER BY p.name ASC
       LIMIT 50`,
      [branchId],
    ),
    dbQuery<ProductVelocityRow[]>(
      `SELECT
         p.id,
         p.name,
         p.unit,
         COALESCE(bs.stock, 0) AS stock,
         p.min_stock,
         COALESCE(v.qty_30d, 0) AS qty_30d
       FROM products p
       ${BRANCH_STOCK_JOIN}
       LEFT JOIN (
         SELECT
           si.product_id,
           COALESCE(SUM(si.quantity), 0) AS qty_30d
         FROM sale_items si
         INNER JOIN sales s ON s.id = si.sale_id
         WHERE s.created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY) AND s.branch_id = ?
         GROUP BY si.product_id
       ) v ON v.product_id = p.id
       WHERE p.is_active = 1
       ORDER BY COALESCE(v.qty_30d, 0) DESC, bs.stock ASC
       LIMIT 12`,
      [branchId, branchId],
    ),
  ]);

  const productVelocity = productVelocityRows.map((row) => {
    const qty30d = toNumber(row.qty_30d);
    const dailyVelocity = qty30d > 0 ? toFixedNumber(qty30d / 30) : 0;
    const rawDaysToStockout = dailyVelocity > 0 ? row.stock / dailyVelocity : null;
    const daysToStockout =
      rawDaysToStockout !== null && Number.isFinite(rawDaysToStockout)
        ? toFixedNumber(rawDaysToStockout)
        : null;

    return {
      id: row.id,
      name: row.name,
      unit: row.unit,
      stock: Number(row.stock ?? 0),
      minStock: Number(row.min_stock ?? 0),
      qty30d,
      dailyVelocity,
      daysToStockout,
      risk: getVelocityRisk(Number(row.stock ?? 0), Number(row.min_stock ?? 0), daysToStockout),
    } satisfies ProductVelocityView;
  });

  return {
    todaySalesCount: Number(todaySalesRows[0]?.value ?? 0),
    activeProductsCount: Number(activeProductsRows[0]?.value ?? 0),
    activeCustomersCount: Number(activeCustomersRows[0]?.value ?? 0),
    lowStockCount: Number(lowStockRows[0]?.value ?? 0),
    outOfStockCount: Number(outOfStockRows[0]?.value ?? 0),
    newCustomers30dCount: Number(newCustomersRows[0]?.value ?? 0),
    recentSales,
    lowStockAlertProducts,
    outOfStockAlertProducts,
    productVelocity,
  };
}

export const generateMetadata = titled("Dashboard");

export default async function DashboardPage() {
  const t = await getT();
  const user = await guardModulePage("dashboard");
  const [settings, permissions] = await Promise.all([
    getSiteSettingsForDisplay(),
    getUserPermissionMap(user),
  ]);
  const data = await getDashboardData(settings.timezone, user.branch_id);

  return (
    <div className="space-y-6">
      <StockWarnings
        lowStockProducts={data.lowStockAlertProducts}
        outOfStockProducts={data.outOfStockAlertProducts}
      />

      {/* KPI Stats Grid */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          title={t("Today Invoices")}
          value={String(data.todaySalesCount)}
          icon={<ShoppingBag size={16} />}
          accent="blue"
          helperText={t("Completed counter checkouts")}
        />
        <StatCard
          title={t("Active Products")}
          value={String(data.activeProductsCount)}
          icon={<Package size={16} />}
          accent="emerald"
          helperText={t("In active retail catalog")}
        />
        <StatCard
          title={t("Registered Clients")}
          value={String(data.activeCustomersCount)}
          icon={<Users size={16} />}
          accent="purple"
          helperText={t("+{newCustomers30dCount} new in 30d", { newCustomers30dCount: data.newCustomers30dCount })}
        />
        <StatCard
          title={t("Inventory Risks")}
          value={String(data.lowStockCount + data.outOfStockCount)}
          icon={<AlertTriangle size={16} />}
          accent="rose"
          helperText={t("{outOfStockCount} out of stock, {lowStockCount} low", { outOfStockCount: data.outOfStockCount, lowStockCount: data.lowStockCount })}
        />
      </div>

      {/* Quick Launchpad Shortcuts */}
      <div className="space-y-2">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
          {t("Quick Actions")}
        </h3>
        <DashboardShortcuts
          allowed={{
            "/pos": permissions.sales.can_add,
            "/products": permissions.products.can_view,
            "/stock": permissions.stock.can_view,
            "/sales": permissions.sales.can_view,
          }}
        />
      </div>

      {/* 2-Column Main Data Stream */}
      <div className="grid gap-6 xl:grid-cols-12">
        {/* Recent Transactions (7 cols) */}
        <div className="space-y-3 xl:col-span-7">
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 p-4">
              <div>
                <h3 className="text-sm font-semibold tracking-tight text-slate-900">
                  {t("Recent Transactions")}
                </h3>
                <p className="text-xs text-slate-500">{t("Latest sales orders and counter checkouts")}</p>
              </div>
              {permissions.sales.can_view ? (
                <Link
                  href="/sales"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700"
                >
                  {t("View All")}
                  <ArrowRight size={13} />
                </Link>
              ) : null}
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-full text-xs">
                <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-100">
                  <tr>
                    <th className="p-3 text-left">{t("Invoice")}</th>
                    <th className="p-3 text-left">{t("Customer")}</th>
                    <th className="p-3 text-right">{t("Total")}</th>
                    <th className="p-3 text-right">{t("Status")}</th>
                    <th className="p-3 text-right">{t("Date")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.recentSales.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-8 text-center text-slate-400">
                        {t("No transactions recorded yet.")}
                      </td>
                    </tr>
                  ) : (
                    data.recentSales.map((sale) => {
                      const hasDue = Number(sale.due) > 0;
                      return (
                        <tr key={sale.id} className="hover:bg-slate-50/60 transition-colors">
                          <td className="p-3 font-semibold text-slate-900">#{sale.id}</td>
                          <td className="p-3">
                            <p className="font-medium text-slate-900">
                              {sale.customer_name || t("Walk-in Customer")}
                            </p>
                            <p className="text-[11px] text-slate-400 font-mono">
                              {sale.customer_phone}
                            </p>
                          </td>
                          <td className="p-3 text-right font-bold text-slate-900 tabular-nums">
                            {formatTaka(sale.total, settings)}
                          </td>
                          <td className="p-3 text-right">
                            {hasDue ? (
                              <Badge variant="warning" size="sm" dot>
                                {t("Due {amount}", { amount: formatTaka(sale.due, settings) })}
                              </Badge>
                            ) : (
                              <Badge variant="success" size="sm">
                                {t("Cleared")}
                              </Badge>
                            )}
                          </td>
                          <td className="p-3 text-right text-slate-500 tabular-nums">
                            {formatDateTime(sale.created_at, settings)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>

        {/* Product Stock Velocity & Stockout Risk (5 cols) */}
        <div className="space-y-3 xl:col-span-5">
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 p-4">
              <div>
                <h3 className="text-sm font-semibold tracking-tight text-slate-900">
                  {t("Inventory Velocity (30d)")}
                </h3>
                <p className="text-xs text-slate-500">{t("Stock run-out risk and velocity forecasting")}</p>
              </div>
              {permissions.stock.can_view ? (
                <Link
                  href="/stock"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700"
                >
                  {t("Stock Ledger")}
                  <ArrowRight size={13} />
                </Link>
              ) : null}
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-full text-xs">
                <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-100">
                  <tr>
                    <th className="p-3 text-left">{t("Product")}</th>
                    <th className="p-3 text-right">{t("Sold")}</th>
                    <th className="p-3 text-right">{t("Stock")}</th>
                    <th className="p-3 text-right">{t("Risk Level")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.productVelocity.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="p-8 text-center text-slate-400">
                        {t("No product velocity data available.")}
                      </td>
                    </tr>
                  ) : (
                    data.productVelocity.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50/60 transition-colors">
                        <td className="p-3">
                          <p className="font-medium text-slate-900 truncate max-w-[140px]">
                            {item.name}
                          </p>
                          <p className="text-[10px] text-slate-400">
                            {t("{quantity} a day", { quantity: formatQuantity(item.dailyVelocity, item.unit) })}
                          </p>
                        </td>
                        <td className="p-3 text-right tabular-nums font-semibold text-slate-700">
                          {formatQuantity(item.qty30d)}
                        </td>
                        <td className="p-3 text-right tabular-nums font-semibold text-slate-900">
                          {formatQuantity(item.stock)}
                        </td>
                        <td className="p-3 text-right">{velocityRiskBadge(item.risk, t)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

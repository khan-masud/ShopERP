import Link from "next/link";
import type { RowDataPacket } from "mysql2/promise";
import { AlertTriangle, ArrowRight, Package, ShoppingBag, Users } from "lucide-react";
import { DashboardShortcuts } from "@/components/dashboard/DashboardShortcuts";
import { StockWarnings } from "@/components/dashboard/StockWarnings";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { StatCard } from "@/components/ui/StatCard";
import { dbQuery } from "@/lib/server/db";
import { assertPermission } from "@/lib/server/permissions";
import { requireUserForPage } from "@/lib/server/require-user";
import { formatDateTime, formatTaka } from "@/lib/utils";

interface NumberRow extends RowDataPacket {
  value: string | number;
}

interface RecentSaleRow extends RowDataPacket {
  id: number;
  customer_name: string | null;
  customer_phone: string;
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
  stock: number;
  min_stock: number;
}

interface ProductVelocityRow extends RowDataPacket {
  id: string;
  name: string;
  stock: number;
  min_stock: number;
  qty_30d: string;
}

interface CustomerPulseRow extends RowDataPacket {
  id: string;
  name: string | null;
  phone: string;
  sale_count: number;
  qty_total: string;
  last_sale_at: Date | null;
}

interface RefundSummaryRow extends RowDataPacket {
  refund_count: number;
  sales_affected: number;
  units_refunded: string;
}

interface RefundActivityRow extends RowDataPacket {
  id: string;
  sale_id: number;
  refund_note: string | null;
  created_at: Date;
  created_by_name: string | null;
  item_count: number;
  units_refunded: string;
}

type VelocityRisk = "critical" | "high" | "medium" | "safe";

type ProductVelocityView = {
  id: string;
  name: string;
  stock: number;
  minStock: number;
  qty30d: number;
  dailyVelocity: number;
  daysToStockout: number | null;
  risk: VelocityRisk;
};

type DashboardData = {
  dbReady: boolean;
  todaySalesCount: number;
  activeProductsCount: number;
  activeCustomersCount: number;
  lowStockCount: number;
  outOfStockCount: number;
  dueSalesCount: number;
  newCustomers30dCount: number;
  recentSales: RecentSaleRow[];
  lowStockProducts: LowStockRow[];
  lowStockAlertProducts: LowStockRow[];
  outOfStockAlertProducts: LowStockRow[];
  productVelocity: ProductVelocityView[];
  customerPulse: CustomerPulseRow[];
  refundSummary: {
    refundCount: number;
    salesAffected: number;
    unitsRefunded: number;
  };
  refundActivities: RefundActivityRow[];
  refundModuleReady: boolean;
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

function velocityRiskBadge(risk: VelocityRisk) {
  if (risk === "critical") {
    return (
      <Badge variant="danger" size="sm" dot>
        Critical
      </Badge>
    );
  }
  if (risk === "high") {
    return (
      <Badge variant="warning" size="sm" dot>
        High Risk
      </Badge>
    );
  }
  if (risk === "medium") {
    return (
      <Badge variant="info" size="sm">
        Moderate
      </Badge>
    );
  }
  return (
    <Badge variant="success" size="sm">
      Stable
    </Badge>
  );
}

function velocityRiskClass(risk: VelocityRisk) {
  if (risk === "critical") {
    return "bg-red-100 text-red-700";
  }

  if (risk === "high") {
    return "bg-amber-100 text-amber-700";
  }

  if (risk === "medium") {
    return "bg-orange-100 text-orange-700";
  }

  return "bg-emerald-100 text-emerald-700";
}

function buildEmptyData(): DashboardData {
  return {
    dbReady: false,
    todaySalesCount: 0,
    activeProductsCount: 0,
    activeCustomersCount: 0,
    lowStockCount: 0,
    outOfStockCount: 0,
    dueSalesCount: 0,
    newCustomers30dCount: 0,
    recentSales: [],
    lowStockProducts: [],
    lowStockAlertProducts: [],
    outOfStockAlertProducts: [],
    productVelocity: [],
    customerPulse: [],
    refundSummary: {
      refundCount: 0,
      salesAffected: 0,
      unitsRefunded: 0,
    },
    refundActivities: [],
    refundModuleReady: false,
  };
}

async function getDashboardData(): Promise<DashboardData> {
  try {
    const [
      todaySalesRows,
      activeProductsRows,
      activeCustomersRows,
      lowStockRows,
      outOfStockRows,
      dueSalesRows,
      newCustomersRows,
      recentSales,
      lowStockProducts,
      lowStockAlertProducts,
      outOfStockAlertProducts,
      productVelocityRows,
      customerPulse,
    ] = await Promise.all([
      dbQuery<NumberRow[]>(
        `SELECT COUNT(*) AS value
         FROM sales
         WHERE DATE(created_at) = CURRENT_DATE`,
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
         FROM products
         WHERE is_active = 1
           AND stock > 0
           AND stock <= min_stock`,
      ),
      dbQuery<NumberRow[]>(
        `SELECT COUNT(*) AS value
         FROM products
         WHERE is_active = 1
           AND stock <= 0`,
      ),
      dbQuery<NumberRow[]>(
        `SELECT COUNT(*) AS value
         FROM sales
         WHERE due > 0`,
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
         ORDER BY s.created_at DESC
         LIMIT 8`,
      ),
      dbQuery<LowStockRow[]>(
        `SELECT id, name, sku, stock, min_stock
         FROM products
         WHERE is_active = 1
           AND stock > 0
           AND stock <= min_stock
         ORDER BY stock ASC, min_stock DESC, name ASC
         LIMIT 12`,
      ),
      dbQuery<LowStockRow[]>(
        `SELECT id, name, sku, stock, min_stock
         FROM products
         WHERE is_active = 1
           AND stock > 0
           AND stock <= min_stock
         ORDER BY stock ASC, min_stock DESC, name ASC
         LIMIT 50`,
      ),
      dbQuery<LowStockRow[]>(
        `SELECT id, name, sku, stock, min_stock
         FROM products
         WHERE is_active = 1
           AND stock <= 0
         ORDER BY name ASC
         LIMIT 50`,
      ),
      dbQuery<ProductVelocityRow[]>(
        `SELECT
           p.id,
           p.name,
           p.stock,
           p.min_stock,
           COALESCE(v.qty_30d, 0) AS qty_30d
         FROM products p
         LEFT JOIN (
           SELECT
             si.product_id,
             COALESCE(SUM(si.quantity), 0) AS qty_30d
           FROM sale_items si
           INNER JOIN sales s ON s.id = si.sale_id
           WHERE s.created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
           GROUP BY si.product_id
         ) v ON v.product_id = p.id
         WHERE p.is_active = 1
         ORDER BY COALESCE(v.qty_30d, 0) DESC, p.stock ASC
         LIMIT 12`,
      ),
      dbQuery<CustomerPulseRow[]>(
        `SELECT
           c.id,
           c.name,
           c.phone,
           COALESCE(cs.sale_count, 0) AS sale_count,
           COALESCE(cs.qty_total, 0) AS qty_total,
           cs.last_sale_at
         FROM customers c
         LEFT JOIN (
           SELECT
             s.customer_id,
             COUNT(*) AS sale_count,
             COALESCE(SUM(si.quantity), 0) AS qty_total,
             MAX(s.created_at) AS last_sale_at
           FROM sales s
           LEFT JOIN sale_items si ON si.sale_id = s.id
           WHERE s.created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
             AND s.customer_id IS NOT NULL
           GROUP BY s.customer_id
         ) cs ON cs.customer_id = c.id
         WHERE c.is_active = 1
         ORDER BY COALESCE(cs.sale_count, 0) DESC, COALESCE(cs.last_sale_at, '1970-01-01') DESC
         LIMIT 8`,
      ),
    ]);

    let refundSummary = {
      refundCount: 0,
      salesAffected: 0,
      unitsRefunded: 0,
    };
    let refundActivities: RefundActivityRow[] = [];
    let refundModuleReady = true;

    try {
      const [refundSummaryRows, refundActivityRows] = await Promise.all([
        dbQuery<RefundSummaryRow[]>(
          `SELECT
             COUNT(DISTINCT sr.id) AS refund_count,
             COUNT(DISTINCT sr.sale_id) AS sales_affected,
             COALESCE(SUM(sri.quantity), 0) AS units_refunded
           FROM sale_refunds sr
           LEFT JOIN sale_refund_items sri ON sri.refund_id = sr.id
           WHERE sr.created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)`,
        ),
        dbQuery<RefundActivityRow[]>(
          `SELECT
             sr.id,
             sr.sale_id,
             sr.refund_note,
             sr.created_at,
             u.name AS created_by_name,
             COALESCE(COUNT(sri.id), 0) AS item_count,
             COALESCE(SUM(sri.quantity), 0) AS units_refunded
           FROM sale_refunds sr
           LEFT JOIN sale_refund_items sri ON sri.refund_id = sr.id
           LEFT JOIN users u ON u.id = sr.created_by
           WHERE sr.created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
           GROUP BY sr.id, sr.sale_id, sr.refund_note, sr.created_at, u.name
           ORDER BY sr.created_at DESC
           LIMIT 8`,
        ),
      ]);

      const summaryRow = refundSummaryRows[0];
      refundSummary = {
        refundCount: Number(summaryRow?.refund_count ?? 0),
        salesAffected: Number(summaryRow?.sales_affected ?? 0),
        unitsRefunded: toNumber(summaryRow?.units_refunded),
      };
      refundActivities = refundActivityRows;
    } catch {
      refundModuleReady = false;
    }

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
        stock: Number(row.stock ?? 0),
        minStock: Number(row.min_stock ?? 0),
        qty30d,
        dailyVelocity,
        daysToStockout,
        risk: getVelocityRisk(Number(row.stock ?? 0), Number(row.min_stock ?? 0), daysToStockout),
      } satisfies ProductVelocityView;
    });

    return {
      dbReady: true,
      todaySalesCount: Number(todaySalesRows[0]?.value ?? 0),
      activeProductsCount: Number(activeProductsRows[0]?.value ?? 0),
      activeCustomersCount: Number(activeCustomersRows[0]?.value ?? 0),
      lowStockCount: Number(lowStockRows[0]?.value ?? 0),
      outOfStockCount: Number(outOfStockRows[0]?.value ?? 0),
      dueSalesCount: Number(dueSalesRows[0]?.value ?? 0),
      newCustomers30dCount: Number(newCustomersRows[0]?.value ?? 0),
      recentSales,
      lowStockProducts,
      lowStockAlertProducts,
      outOfStockAlertProducts,
      productVelocity,
      customerPulse,
      refundSummary,
      refundActivities,
      refundModuleReady,
    };
  } catch {
    return buildEmptyData();
  }
}

export default async function DashboardPage() {
  const user = await requireUserForPage();
  await assertPermission(user, "dashboard", "view");
  const data = await getDashboardData();

  return (
    <div className="space-y-6">
      {!data.dbReady ? (
        <Card className="border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          Database is not configured yet. Apply the schema and run the admin seed first.
        </Card>
      ) : null}

      {data.dbReady ? (
        <StockWarnings
          lowStockProducts={data.lowStockAlertProducts}
          outOfStockProducts={data.outOfStockAlertProducts}
        />
      ) : null}

      {/* KPI Stats Grid */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          title="Today Invoices"
          value={String(data.todaySalesCount)}
          icon={<ShoppingBag size={16} />}
          accent="blue"
          helperText="Completed counter checkouts"
        />
        <StatCard
          title="Active Products"
          value={String(data.activeProductsCount)}
          icon={<Package size={16} />}
          accent="emerald"
          helperText="In active retail catalog"
        />
        <StatCard
          title="Registered Clients"
          value={String(data.activeCustomersCount)}
          icon={<Users size={16} />}
          accent="purple"
          helperText={`+${data.newCustomers30dCount} new in 30d`}
        />
        <StatCard
          title="Inventory Risks"
          value={String(data.lowStockCount + data.outOfStockCount)}
          icon={<AlertTriangle size={16} />}
          accent="rose"
          helperText={`${data.outOfStockCount} out of stock, ${data.lowStockCount} low`}
        />
      </div>

      {/* Quick Launchpad Shortcuts */}
      <div className="space-y-2">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
          Quick Actions
        </h3>
        <DashboardShortcuts />
      </div>

      {/* 2-Column Main Data Stream */}
      <div className="grid gap-6 xl:grid-cols-12">
        {/* Recent Transactions (7 cols) */}
        <div className="space-y-3 xl:col-span-7">
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 p-4">
              <div>
                <h3 className="text-sm font-semibold tracking-tight text-slate-900">
                  Recent Transactions
                </h3>
                <p className="text-xs text-slate-500">Latest sales orders and counter checkouts</p>
              </div>
              <Link
                href="/sales"
                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700"
              >
                View All
                <ArrowRight size={13} />
              </Link>
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-full text-xs">
                <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-100">
                  <tr>
                    <th className="p-3 text-left">Invoice</th>
                    <th className="p-3 text-left">Customer</th>
                    <th className="p-3 text-right">Total</th>
                    <th className="p-3 text-right">Status</th>
                    <th className="p-3 text-right">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.recentSales.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-8 text-center text-slate-400">
                        No transactions recorded yet.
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
                              {sale.customer_name || "Walk-in Customer"}
                            </p>
                            <p className="text-[11px] text-slate-400 font-mono">
                              {sale.customer_phone}
                            </p>
                          </td>
                          <td className="p-3 text-right font-bold text-slate-900 tabular-nums">
                            {formatTaka(sale.total)}
                          </td>
                          <td className="p-3 text-right">
                            {hasDue ? (
                              <Badge variant="warning" size="sm" dot>
                                Due {formatTaka(sale.due)}
                              </Badge>
                            ) : (
                              <Badge variant="success" size="sm">
                                Cleared
                              </Badge>
                            )}
                          </td>
                          <td className="p-3 text-right text-slate-500 tabular-nums">
                            {formatDateTime(sale.created_at)}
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
                  Inventory Velocity (30d)
                </h3>
                <p className="text-xs text-slate-500">Stock run-out risk and velocity forecasting</p>
              </div>
              <Link
                href="/stock"
                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700"
              >
                Stock Ledger
                <ArrowRight size={13} />
              </Link>
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-full text-xs">
                <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-100">
                  <tr>
                    <th className="p-3 text-left">Product</th>
                    <th className="p-3 text-right">Sold</th>
                    <th className="p-3 text-right">Stock</th>
                    <th className="p-3 text-right">Risk Level</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.productVelocity.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="p-8 text-center text-slate-400">
                        No product velocity data available.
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
                            {item.dailyVelocity} units/day
                          </p>
                        </td>
                        <td className="p-3 text-right tabular-nums font-semibold text-slate-700">
                          {item.qty30d}
                        </td>
                        <td className="p-3 text-right tabular-nums font-semibold text-slate-900">
                          {item.stock}
                        </td>
                        <td className="p-3 text-right">{velocityRiskBadge(item.risk)}</td>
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

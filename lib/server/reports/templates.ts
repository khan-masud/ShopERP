import type { RowDataPacket } from "mysql2/promise";
import { roundMoney } from "@/lib/money";
import { paymentMethodLabel } from "@/lib/payment-methods";
import { listBranches } from "@/lib/server/branches";
import { type BusinessRange, localTimeSql } from "@/lib/server/business-time";
import { dbQuery } from "@/lib/server/db";
import {
  branchParams,
  type GroupBy,
  groupMetrics,
  inBranch,
  loadDailyMetrics,
  marginPercent,
  type ReportScope,
} from "@/lib/server/reports/ledger";
import type { SiteSettingsProfile } from "@/lib/server/site-settings";
import { formatDate, formatDateTime } from "@/lib/utils";

export const TEMPLATE_KEYS = [
  "selling",
  "due",
  "stock",
  "expense",
  "customer",
  "profit",
  "payment",
  "supplier",
] as const;

export type TemplateKey = (typeof TEMPLATE_KEYS)[number];
type ReportRow = Record<string, string | number | null>;

export type ReportTable = {
  key: string;
  title: string;
  columns: string[];
  rows: ReportRow[];
};

type Pagination = {
  page: number;
  page_size: number;
  total_rows: number;
  total_pages: number;
  has_prev: boolean;
  has_next: boolean;
};

type Context = {
  range: ReportScope;
  groupBy: GroupBy;
  page: number;
  pageSize: number;
  settings: SiteSettingsProfile;
  days: Awaited<ReturnType<typeof loadDailyMetrics>>;
};

type TemplateResult = {
  table: ReportTable;
  pagination: Pagination;
  extraTables?: ReportTable[];
};

type Param = string | number | Date | null;
type AnyRow = RowDataPacket & Record<string, unknown>;

const text = (value: unknown) => String(value ?? "");
const money = (value: unknown) => roundMoney(Number(value ?? 0));
const count = (value: unknown) => Number(value ?? 0);
/** Text, so a sale number is not shown as an amount with separators. */
const saleNumber = (value: unknown) => `#${value}`;

function paginate(ctx: Context, totalRows: number): Pagination & { offset: number } {
  const totalPages = Math.max(Math.ceil(totalRows / ctx.pageSize), 1);
  const page = Math.min(ctx.page, totalPages);

  return {
    page,
    page_size: ctx.pageSize,
    total_rows: totalRows,
    total_pages: totalPages,
    has_prev: page > 1,
    has_next: page < totalPages,
    offset: (page - 1) * ctx.pageSize,
  };
}

/** Counts and pages the same query, so the page count always fits the rows. */
async function queryPage(ctx: Context, sql: string, params: Param[], orderBy: string) {
  const countRows = await dbQuery<AnyRow[]>(`SELECT COUNT(*) AS total FROM (${sql}) counted`, params);
  const { offset, ...pagination } = paginate(ctx, count(countRows[0]?.total));
  const rows = await dbQuery<AnyRow[]>(`${sql} ORDER BY ${orderBy} LIMIT ? OFFSET ?`, [
    ...params,
    ctx.pageSize,
    offset,
  ]);

  return { rows, pagination };
}

const monthOf = (column: string, range: BusinessRange) =>
  `DATE_FORMAT(${localTimeSql(column, range)}, '%Y-%m')`;

/** Sales and refunds as separate rows, each on its own date. Its values are movementParams. */
const MOVEMENTS_SQL = `
  SELECT s.id AS sale_id, s.created_at AS happened_at, 'Sale' AS type,
         COALESCE(s.customer_name, s.customer_phone, 'Walk-in') AS customer_name,
         s.original_total AS amount,
         s.due AS due_amount,
         COALESCE((SELECT SUM(p.amount) FROM payment_entries p
                   WHERE p.kind = 'sale' AND p.sale_id = s.id), 0) AS paid_amount,
         (SELECT SUM(si.net_total) FROM sale_items si WHERE si.sale_id = s.id) AS revenue,
         (SELECT SUM(si.net_total - si.buy_price * si.original_quantity)
          FROM sale_items si WHERE si.sale_id = s.id) AS profit
  FROM sales s
  WHERE s.created_at >= ? AND s.created_at < ? AND ${inBranch("s.branch_id")}
  UNION ALL
  SELECT r.sale_id, r.created_at, 'Refund',
         COALESCE(s.customer_name, s.customer_phone, 'Walk-in'),
         -r.refund_amount,
         0,
         -COALESCE(r.cash_returned, 0),
         (SELECT -SUM(ri.net_total) FROM sale_refund_items ri WHERE ri.refund_id = r.id),
         (SELECT -SUM(ri.net_total - ri.buy_price * ri.quantity)
          FROM sale_refund_items ri WHERE ri.refund_id = r.id)
  FROM sale_refunds r
  INNER JOIN sales s ON s.id = r.sale_id
  WHERE r.created_at >= ? AND r.created_at < ? AND ${inBranch("s.branch_id")}`;

const scopeParams = (range: ReportScope) => [range.start, range.end, ...branchParams(range)];
const movementParams = (range: ReportScope) => [...scopeParams(range), ...scopeParams(range)];

function activePeriods(ctx: Context) {
  return groupMetrics(ctx.days, ctx.range, ctx.groupBy)
    .filter((item) =>
      Object.entries(item).some(([key, value]) => key !== "period" && value !== 0),
    )
    .reverse();
}

function pageOf<T>(ctx: Context, items: T[]) {
  const { offset, ...pagination } = paginate(ctx, items.length);
  return { items: items.slice(offset, offset + ctx.pageSize), pagination };
}

async function selling(ctx: Context): Promise<TemplateResult> {
  const table = { key: "selling-report", title: "Selling Report" };

  if (ctx.groupBy === "month") {
    const { items, pagination } = pageOf(ctx, activePeriods(ctx));
    return {
      pagination,
      table: {
        ...table,
        columns: ["Month", "Sell", "Amount", "Refund Amount", "Due Amount", "Collected Amount", "Profit"],
        rows: items.map((item) => ({
          Month: item.period,
          Sell: item.sale_count,
          Amount: item.sales_total,
          "Refund Amount": item.refund_total,
          "Due Amount": item.due_total,
          "Collected Amount": item.collected_total,
          Profit: item.gross_profit,
        })),
      },
    };
  }

  const { rows, pagination } = await queryPage(
    ctx,
    MOVEMENTS_SQL,
    movementParams(ctx.range),
    "happened_at DESC, sale_id DESC, type ASC",
  );

  return {
    pagination,
    table: {
      ...table,
      columns: ["Date", "Sale ID", "Type", "Customer", "Amount", "Due Amount", "Paid Amount", "Profit"],
      rows: rows.map((row) => ({
        Date: formatDateTime(row.happened_at as Date, ctx.settings),
        "Sale ID": saleNumber(row.sale_id),
        Type: text(row.type),
        Customer: text(row.customer_name),
        Amount: money(row.amount),
        "Due Amount": money(row.due_amount),
        "Paid Amount": money(row.paid_amount),
        Profit: money(row.profit),
      })),
    },
  };
}

async function due(ctx: Context): Promise<TemplateResult> {
  const monthly = ctx.groupBy === "month";
  const month = monthOf("s.created_at", ctx.range);
  const { rows, pagination } = await queryPage(
    ctx,
    `SELECT ${monthly ? `${month} AS period_month,` : ""}
            c.id AS customer_id,
            MAX(s.created_at) AS latest_sale_at,
            COALESCE(MAX(c.name), 'No name') AS customer_name,
            MAX(c.phone) AS customer_phone,
            GROUP_CONCAT(s.id ORDER BY s.id DESC SEPARATOR ', ') AS sale_ids,
            SUM(s.total) AS total_amount,
            SUM(s.paid) AS paid_amount,
            SUM(s.due) AS due_amount,
            SUM(COALESCE(dp.collected, 0)) AS due_collected
     FROM sales s
     INNER JOIN customers c ON c.id = s.customer_id
     LEFT JOIN (
       SELECT sale_id, SUM(amount) AS collected FROM due_payments GROUP BY sale_id
     ) dp ON dp.sale_id = s.id
     WHERE s.created_at >= ? AND s.created_at < ? AND ${inBranch("s.branch_id")} AND s.due > 0
     GROUP BY ${monthly ? "period_month, " : ""}c.id`,
    scopeParams(ctx.range),
    `${monthly ? "period_month DESC, " : ""}latest_sale_at DESC, customer_id`,
  );

  const first = monthly ? "Month" : "Date";
  return {
    pagination,
    table: {
      key: "due-report",
      title: "Due Report",
      columns: [first, "Customer", "Phone", "Sell IDs", "Total Amount", "Paid", "Due Amount", "Due Collected"],
      rows: rows.map((row) => ({
        [first]: monthly
          ? text(row.period_month)
          : formatDateTime(row.latest_sale_at as Date, ctx.settings),
        Customer: text(row.customer_name),
        Phone: text(row.customer_phone),
        "Sell IDs": text(row.sale_ids),
        "Total Amount": money(row.total_amount),
        Paid: money(row.paid_amount),
        "Due Amount": money(row.due_amount),
        "Due Collected": money(row.due_collected),
      })),
    },
  };
}

async function customer(ctx: Context): Promise<TemplateResult> {
  const { rows, pagination } = await queryPage(
    ctx,
    `SELECT s.customer_id,
            MAX(s.created_at) AS latest_sale_at,
            IF(s.customer_id IS NULL, 'Walk-in', COALESCE(MAX(c.name), 'No name')) AS customer_name,
            MAX(c.phone) AS customer_phone,
            GROUP_CONCAT(s.id ORDER BY s.id DESC SEPARATOR ', ') AS sale_ids,
            COUNT(*) AS sale_count,
            SUM(s.total) AS total_amount,
            SUM(s.paid) AS paid_amount,
            SUM(s.due) AS due_amount
     FROM sales s
     LEFT JOIN customers c ON c.id = s.customer_id
     WHERE s.created_at >= ? AND s.created_at < ? AND ${inBranch("s.branch_id")}
     GROUP BY s.customer_id`,
    scopeParams(ctx.range),
    "latest_sale_at DESC, customer_id",
  );

  return {
    pagination,
    table: {
      key: "customer-report",
      title: "Customer Report",
      columns: ["Date", "Customer", "Phone", "Sell IDs", "Sell", "Paid", "Due Amount", "Total Amount"],
      rows: rows.map((row) => ({
        Date: formatDateTime(row.latest_sale_at as Date, ctx.settings),
        Customer: text(row.customer_name),
        Phone: text(row.customer_phone),
        "Sell IDs": text(row.sale_ids),
        Sell: count(row.sale_count),
        Paid: money(row.paid_amount),
        "Due Amount": money(row.due_amount),
        "Total Amount": money(row.total_amount),
      })),
    },
  };
}

async function stock(ctx: Context): Promise<TemplateResult> {
  const monthly = ctx.groupBy === "month";
  const month = monthOf("sh.created_at", ctx.range);
  // Stock before and after belongs to one branch, so branches are never mixed in a row.
  const showBranches = ctx.range.branchId === null && (await listBranches(true)).length > 1;
  const withBranch = (columns: string[]) => [
    columns[0],
    ...(showBranches ? ["Branch"] : []),
    ...columns.slice(1),
  ];
  const bounds = scopeParams(ctx.range);
  const edge = (column: string, direction: "ASC" | "DESC") =>
    `CAST(SUBSTRING_INDEX(GROUP_CONCAT(sh.${column} ORDER BY sh.created_at ${direction}, sh.quantity_after ${direction === "ASC" ? "DESC" : "ASC"} SEPARATOR ','), ',', 1) AS DECIMAL(12,3))`;

  const { rows, pagination } = await queryPage(
    ctx,
    `SELECT ${monthly ? `${month} AS period_month,` : ""}
            sh.product_id,
            MAX(b.name) AS branch_name,
            MAX(sh.product_name) AS product_name,
            MAX(sh.created_at) AS last_changed_at,
            ${edge("quantity_before", "ASC")} AS previous_stock,
            ${edge("quantity_after", "DESC")} AS current_stock,
            IF(COUNT(DISTINCT sh.change_type) = 1, MAX(sh.change_type), 'mixed') AS change_type,
            SUM(sh.quantity_change) AS quantity_change,
            SUM(IF(sh.change_type = 'restock', sh.quantity_change, 0)) AS restock_units,
            -SUM(IF(sh.change_type = 'sale', sh.quantity_change, 0)) AS sale_units,
            SUM(IF(sh.change_type = 'adjustment', sh.quantity_change, 0)) AS adjustment_units,
            SUM(IF(sh.change_type = 'transfer', sh.quantity_change, 0)) AS transfer_units
     FROM stock_history sh
     LEFT JOIN branches b ON b.id = sh.branch_id
     WHERE sh.created_at >= ? AND sh.created_at < ? AND ${inBranch("sh.branch_id")}
     GROUP BY ${monthly ? "period_month, " : ""}sh.branch_id, sh.product_id`,
    bounds,
    monthly
      ? "period_month DESC, product_name ASC, branch_name"
      : "last_changed_at DESC, product_name ASC, branch_name",
  );

  if (monthly) {
    const details = await dbQuery<AnyRow[]>(
      `SELECT ${month} AS period_month,
              MAX(b.name) AS branch_name,
              MAX(sh.product_name) AS product_name,
              SUM(IF(sh.change_type = 'restock', sh.quantity_change, 0)) AS restock_units,
              SUM(IF(sh.change_type = 'adjustment', sh.quantity_change, 0)) AS adjustment_units,
              SUM(sh.change_type = 'restock') AS restock_entries,
              SUM(sh.change_type = 'adjustment') AS adjustment_entries
       FROM stock_history sh
       LEFT JOIN branches b ON b.id = sh.branch_id
       WHERE sh.created_at >= ? AND sh.created_at < ? AND ${inBranch("sh.branch_id")} AND sh.change_type IN ('restock', 'adjustment')
       GROUP BY period_month, sh.branch_id, sh.product_id
       ORDER BY period_month DESC, product_name ASC
       LIMIT 500`,
      bounds,
    );

    return {
      pagination,
      table: {
        key: "stock-report",
        title: "Stock Report",
        columns: withBranch(["Month", "Product", "Previous Stock", "Current Stock", "Restock Units", "Sold Units", "Adjustment Units", ...(showBranches ? ["Transfer Units"] : [])]),
        rows: rows.map((row) => ({
          Month: text(row.period_month),
          Branch: text(row.branch_name),
          Product: text(row.product_name),
          "Previous Stock": count(row.previous_stock),
          "Current Stock": count(row.current_stock),
          "Restock Units": count(row.restock_units),
          "Sold Units": count(row.sale_units),
          "Adjustment Units": count(row.adjustment_units),
          "Transfer Units": count(row.transfer_units),
        })),
      },
      extraTables: [
        {
          key: "stock-restock-adjustment",
          title: "Restock And Adjustment Details",
          columns: withBranch(["Month", "Product", "Restock Units", "Adjustment Units", "Restock Entries", "Adjustment Entries"]),
          rows: details.map((row) => ({
            Month: text(row.period_month),
            Branch: text(row.branch_name),
            Product: text(row.product_name),
            "Restock Units": count(row.restock_units),
            "Adjustment Units": count(row.adjustment_units),
            "Restock Entries": count(row.restock_entries),
            "Adjustment Entries": count(row.adjustment_entries),
          })),
        },
      ],
    };
  }

  const details = await dbQuery<AnyRow[]>(
    `SELECT sh.created_at, b.name AS branch_name, sh.product_name, sh.change_type,
            sh.quantity_change, sh.quantity_before, sh.quantity_after, sh.note
     FROM stock_history sh
     LEFT JOIN branches b ON b.id = sh.branch_id
     WHERE sh.created_at >= ? AND sh.created_at < ? AND ${inBranch("sh.branch_id")}
       AND sh.change_type <> 'sale'
     ORDER BY sh.created_at DESC, sh.id DESC
     LIMIT 200`,
    bounds,
  );

  return {
    pagination,
    table: {
      key: "stock-report",
      title: "Stock Report",
      columns: withBranch(["Date", "Product", "Previous Stock", "Current Stock", "Change Type", "Change Units"]),
      rows: rows.map((row) => ({
        Date: formatDateTime(row.last_changed_at as Date, ctx.settings),
        Branch: text(row.branch_name),
        Product: text(row.product_name),
        "Previous Stock": count(row.previous_stock),
        "Current Stock": count(row.current_stock),
        "Change Type": text(row.change_type),
        "Change Units": count(row.quantity_change),
      })),
    },
    extraTables: [
      {
        key: "stock-restock-adjustment",
        title: "Restock And Adjustment Details",
        columns: withBranch(["Date", "Product", "Change Type", "Change Units", "Previous Stock", "Current Stock", "Note"]),
        rows: details.map((row) => ({
          Date: formatDateTime(row.created_at as Date, ctx.settings),
          Branch: text(row.branch_name),
          Product: text(row.product_name),
          "Change Type": text(row.change_type),
          "Change Units": count(row.quantity_change),
          "Previous Stock": count(row.quantity_before),
          "Current Stock": count(row.quantity_after),
          Note: text(row.note),
        })),
      },
    ],
  };
}

async function expense(ctx: Context): Promise<TemplateResult> {
  const params = [ctx.range.from, ctx.range.to, ...branchParams(ctx.range)];

  if (ctx.groupBy === "month") {
    const { rows, pagination } = await queryPage(
      ctx,
      `SELECT DATE_FORMAT(expense_date, '%Y-%m') AS period_month, category,
              COUNT(*) AS entries, SUM(amount) AS total_amount
       FROM expenses
       WHERE expense_date BETWEEN ? AND ? AND is_deleted = 0 AND ${inBranch("branch_id")}
       GROUP BY period_month, category`,
      params,
      "period_month DESC, total_amount DESC, category",
    );

    return {
      pagination,
      table: {
        key: "expense-report",
        title: "Expense Report",
        columns: ["Month", "Category", "Entries", "Amount"],
        rows: rows.map((row) => ({
          Month: text(row.period_month),
          Category: text(row.category),
          Entries: count(row.entries),
          Amount: money(row.total_amount),
        })),
      },
    };
  }

  const { rows, pagination } = await queryPage(
    ctx,
    `SELECT id, expense_date, title, category, amount, note, created_at
     FROM expenses
     WHERE expense_date BETWEEN ? AND ? AND is_deleted = 0 AND ${inBranch("branch_id")}`,
    params,
    "expense_date DESC, created_at DESC, id",
  );

  return {
    pagination,
    table: {
      key: "expense-report",
      title: "Expense Report",
      columns: ["Date", "Expense", "Category", "Amount", "Where/Note"],
      rows: rows.map((row) => ({
        Date: formatDate(text(row.expense_date), ctx.settings),
        Expense: text(row.title),
        Category: text(row.category),
        Amount: money(row.amount),
        "Where/Note": text(row.note),
      })),
    },
  };
}

async function profit(ctx: Context): Promise<TemplateResult> {
  const periods = activePeriods(ctx);
  const table = { key: "profit-report", title: "Profit Report" };

  if (ctx.groupBy === "month") {
    const { items, pagination } = pageOf(ctx, periods);
    return {
      pagination,
      table: {
        ...table,
        columns: ["Month", "Sell", "Sales", "Collected Amount", "Due", "Gross Profit", "Expenses", "Stock Purchase Expenses", "Net Profit", "Margin %"],
        rows: items.map((item) => ({
          Month: item.period,
          Sell: item.sale_count,
          Sales: item.sales_total,
          "Collected Amount": item.collected_total,
          Due: item.due_total,
          "Gross Profit": item.gross_profit,
          Expenses: roundMoney(item.expense_total - item.purchase_total),
          "Stock Purchase Expenses": item.purchase_total,
          "Net Profit": item.net_profit,
          "Margin %": marginPercent(item.gross_profit, item.net_revenue),
        })),
      },
    };
  }

  const { rows, pagination } = await queryPage(
    ctx,
    MOVEMENTS_SQL,
    movementParams(ctx.range),
    "happened_at DESC, sale_id DESC, type ASC",
  );

  return {
    pagination,
    table: {
      ...table,
      columns: ["Date", "Sale ID", "Type", "Sales", "Paid Amount", "Due", "Profit", "Margin %"],
      rows: rows.map((row) => ({
        Date: formatDateTime(row.happened_at as Date, ctx.settings),
        "Sale ID": saleNumber(row.sale_id),
        Type: text(row.type),
        Sales: money(row.amount),
        "Paid Amount": money(row.paid_amount),
        Due: money(row.due_amount),
        Profit: money(row.profit),
        "Margin %": marginPercent(
          Math.sign(count(row.revenue)) * count(row.profit),
          Math.abs(count(row.revenue)),
        ),
      })),
    },
    extraTables: [
      {
        key: "profit-daily-summary",
        title: "Daily Profitability Summary",
        columns: ["Date", "Sales", "Gross Profit", "Expenses", "Stock Purchase Expenses", "Net Profit", "Margin %"],
        rows: periods.slice(0, 366).map((item) => ({
          Date: formatDate(item.period, ctx.settings),
          Sales: item.sales_total,
          "Gross Profit": item.gross_profit,
          Expenses: roundMoney(item.expense_total - item.purchase_total),
          "Stock Purchase Expenses": item.purchase_total,
          "Net Profit": item.net_profit,
          "Margin %": marginPercent(item.gross_profit, item.net_revenue),
        })),
      },
    ],
  };
}

/** Money taken by each person with each method, for closing the till. */
async function payment(ctx: Context): Promise<TemplateResult> {
  const monthly = ctx.groupBy === "month";
  const local = localTimeSql("p.created_at", ctx.range);
  const { rows, pagination } = await queryPage(
    ctx,
    `SELECT DATE_FORMAT(${local}, '${monthly ? "%Y-%m" : "%Y-%m-%d"}') AS period,
            p.created_by,
            COALESCE(MAX(u.name), 'Unknown') AS staff_name,
            p.method,
            SUM(IF(p.kind = 'sale', p.amount, 0)) AS sale_amount,
            SUM(IF(p.kind = 'due', p.amount, 0)) AS due_amount,
            -SUM(IF(p.kind = 'refund', p.amount, 0)) AS refund_amount,
            SUM(p.amount) AS net_amount
     FROM payment_entries p
     LEFT JOIN users u ON u.id = p.created_by
     WHERE p.created_at >= ? AND p.created_at < ? AND ${inBranch("p.branch_id")}
     GROUP BY period, p.created_by, p.method`,
    scopeParams(ctx.range),
    "period DESC, staff_name ASC, created_by, method ASC",
  );

  const first = monthly ? "Month" : "Date";
  return {
    pagination,
    table: {
      key: "payment-report",
      title: "Payment Report",
      columns: [first, "Staff", "Method", "Sales Amount", "Due Collected Amount", "Refund Amount", "Net Amount"],
      rows: rows.map((row) => ({
        [first]: monthly ? text(row.period) : formatDate(text(row.period), ctx.settings),
        Staff: text(row.staff_name),
        Method: paymentMethodLabel(text(row.method)),
        "Sales Amount": money(row.sale_amount),
        "Due Collected Amount": money(row.due_amount),
        "Refund Amount": money(row.refund_amount),
        "Net Amount": money(row.net_amount),
      })),
    },
  };
}

/** What came from each supplier, what was paid and what the shop still owes them. */
async function supplier(ctx: Context): Promise<TemplateResult> {
  const { rows, pagination } = await queryPage(
    ctx,
    `SELECT s.id, s.name, s.phone, s.due,
            COALESCE(r.received, 0) AS received,
            COALESCE(r.returned, 0) AS returned,
            COALESCE(p.paid, 0) AS paid
     FROM suppliers s
     LEFT JOIN (
       SELECT supplier_id,
              SUM(IF(kind = 'receive', total, 0)) AS received,
              SUM(IF(kind = 'return', total, 0)) AS returned
       FROM purchase_receipts
       WHERE created_at >= ? AND created_at < ? AND ${inBranch("branch_id")}
       GROUP BY supplier_id
     ) r ON r.supplier_id = s.id
     LEFT JOIN (
       SELECT supplier_id, SUM(amount) AS paid
       FROM supplier_payments
       WHERE created_at >= ? AND created_at < ? AND ${inBranch("branch_id")}
       GROUP BY supplier_id
     ) p ON p.supplier_id = s.id
     WHERE s.due <> 0 OR r.supplier_id IS NOT NULL OR p.supplier_id IS NOT NULL`,
    movementParams(ctx.range),
    "due DESC, name ASC, id",
  );

  return {
    pagination,
    table: {
      key: "supplier-report",
      title: "Supplier Report",
      columns: ["Supplier", "Phone", "Received Amount", "Returned Amount", "Paid Amount", "Due Now Amount"],
      rows: rows.map((row) => ({
        Supplier: text(row.name),
        Phone: text(row.phone),
        "Received Amount": money(row.received),
        "Returned Amount": money(row.returned),
        "Paid Amount": money(row.paid),
        "Due Now Amount": money(row.due),
      })),
    },
  };
}

export const templateBuilders: Record<TemplateKey, (ctx: Context) => Promise<TemplateResult>> = {
  selling,
  due,
  stock,
  expense,
  customer,
  profit,
  payment,
  supplier,
};

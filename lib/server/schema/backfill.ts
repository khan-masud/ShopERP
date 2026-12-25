/**
 * Fills the ledger columns for sales that were made before those columns existed.
 * It runs after migrations and after restoring an older backup. Sales that are
 * already filled have original_total set, so running it again changes nothing.
 */
const REFUNDED_BY_SALE = `
  SELECT sale_id, SUM(refund_amount) AS amount
  FROM sale_refunds
  GROUP BY sale_id`;

export const ledgerBackfillStatements: string[] = [
  // Quantity that was sold, before anything was returned.
  `UPDATE sale_items si
   INNER JOIN sales s ON s.id = si.sale_id AND s.original_total IS NULL
   LEFT JOIN (
     SELECT sale_item_id, SUM(quantity) AS quantity
     FROM sale_refund_items
     GROUP BY sale_item_id
   ) r ON r.sale_item_id = si.id
   SET si.original_quantity = si.quantity + COALESCE(r.quantity, 0)`,

  `UPDATE sale_refund_items SET net_total = refund_total WHERE net_total IS NULL`,

  // A sale with a later due payment was not fully paid at the counter, so the money
  // taken at the counter is what is paid now minus the later payments.
  `UPDATE sales s
   INNER JOIN (
     SELECT sale_id, SUM(amount) AS amount
     FROM due_payments
     WHERE sale_id IS NOT NULL
     GROUP BY sale_id
   ) d ON d.sale_id = s.id
   LEFT JOIN (${REFUNDED_BY_SALE}) r ON r.sale_id = s.id
   SET s.tendered = GREATEST(s.paid - d.amount, 0)
   WHERE s.original_total IS NULL AND r.sale_id IS NULL`,

  // Each line's share of what the customer was charged after the discount.
  `UPDATE sale_items si
   INNER JOIN sales s ON s.id = si.sale_id AND s.original_total IS NULL
   INNER JOIN (
     SELECT sale_id, SUM(sell_price * original_quantity) AS gross
     FROM sale_items
     GROUP BY sale_id
   ) g ON g.sale_id = s.id
   LEFT JOIN (${REFUNDED_BY_SALE}) r ON r.sale_id = s.id
   SET si.net_total = IF(
     g.gross > 0,
     ROUND(si.sell_price * si.original_quantity * (s.total + COALESCE(r.amount, 0)) / g.gross, 2),
     0
   )`,

  // Put the leftover paisa on one line so the lines add up to the sale.
  `UPDATE sale_items si
   INNER JOIN (
     SELECT s.id AS sale_id,
            MAX(i.id) AS item_id,
            s.total + COALESCE(MAX(r.amount), 0) - SUM(i.net_total) AS difference
     FROM sales s
     INNER JOIN sale_items i ON i.sale_id = s.id
     LEFT JOIN (${REFUNDED_BY_SALE}) r ON r.sale_id = s.id
     WHERE s.original_total IS NULL
     GROUP BY s.id, s.total
   ) x ON x.item_id = si.id
   SET si.net_total = si.net_total + x.difference
   WHERE x.difference <> 0`,

  // Money handed back on each refund: what had been paid above the total that was left.
  `UPDATE sale_refunds sr
   INNER JOIN (
     SELECT id, handed_back - LAG(handed_back, 1, 0) OVER (PARTITION BY sale_id ORDER BY created_at, id) AS cash
     FROM (
       SELECT sr2.id, sr2.sale_id, sr2.created_at,
              GREATEST(
                LEAST(s.tendered, s.total + r.amount) + COALESCE(d.amount, 0) - (
                  s.total + r.amount
                  - SUM(sr2.refund_amount) OVER (PARTITION BY sr2.sale_id ORDER BY sr2.created_at, sr2.id)
                ),
                0
              ) AS handed_back
       FROM sale_refunds sr2
       INNER JOIN sales s ON s.id = sr2.sale_id
       INNER JOIN (${REFUNDED_BY_SALE}) r ON r.sale_id = s.id
       LEFT JOIN (
         SELECT sale_id, SUM(amount) AS amount FROM due_payments GROUP BY sale_id
       ) d ON d.sale_id = s.id
       WHERE s.original_total IS NULL
     ) running
   ) x ON x.id = sr.id
   SET sr.cash_returned = x.cash
   WHERE sr.cash_returned IS NULL`,

  `INSERT INTO payment_entries (id, kind, source_id, sale_id, customer_id, method, amount, created_by, created_at)
   SELECT UUID(), 'sale', s.id, s.id, s.customer_id, 'cash',
          LEAST(s.tendered, s.total + COALESCE(r.amount, 0)), s.created_by, s.created_at
   FROM sales s
   LEFT JOIN (${REFUNDED_BY_SALE}) r ON r.sale_id = s.id
   WHERE s.original_total IS NULL
     AND LEAST(s.tendered, s.total + COALESCE(r.amount, 0)) > 0
     AND NOT EXISTS (SELECT 1 FROM payment_entries p WHERE p.kind = 'sale' AND p.sale_id = s.id)`,

  `INSERT INTO payment_entries (id, kind, source_id, sale_id, customer_id, method, amount, created_by, created_at)
   SELECT UUID(), 'due', d.id, d.sale_id, d.customer_id, d.method, d.amount, d.created_by, d.created_at
   FROM due_payments d
   WHERE NOT EXISTS (SELECT 1 FROM payment_entries p WHERE p.kind = 'due' AND p.source_id = d.id)`,

  `INSERT INTO payment_entries (id, kind, source_id, sale_id, customer_id, method, amount, created_by, created_at)
   SELECT UUID(), 'refund', r.id, r.sale_id, r.customer_id, 'cash', -r.cash_returned, r.created_by, r.created_at
   FROM sale_refunds r
   WHERE r.cash_returned > 0
     AND NOT EXISTS (SELECT 1 FROM payment_entries p WHERE p.kind = 'refund' AND p.source_id = r.id)`,

  // Last, because original_total marks the sale as filled.
  `UPDATE sales s
   LEFT JOIN (${REFUNDED_BY_SALE}) r ON r.sale_id = s.id
   SET s.discount_amount = GREATEST(s.subtotal - s.total, 0),
       s.original_total = s.total + COALESCE(r.amount, 0)
   WHERE s.original_total IS NULL`,
];

const DEFAULT_BRANCH = `(SELECT id FROM (SELECT id FROM branches WHERE is_default = 1 LIMIT 1) b)`;

/**
 * Puts data from before branches existed into the main branch. It runs after
 * migrations and after restoring a backup, and changes nothing the second time.
 */
export const branchBackfillStatements: string[] = [
  `INSERT INTO branches (id, name, is_default)
   SELECT UUID(), 'Main Branch', 1 FROM DUAL
   WHERE NOT EXISTS (SELECT 1 FROM branches)`,

  `INSERT INTO branch_stock (branch_id, product_id, stock)
   SELECT b.id, p.id, p.stock
   FROM products p
   INNER JOIN branches b ON b.is_default = 1
   WHERE NOT EXISTS (SELECT 1 FROM branch_stock s WHERE s.product_id = p.id)`,

  ...["users", "sales", "payment_entries", "stock_history", "expenses"].map(
    (table) => `UPDATE ${table} SET branch_id = ${DEFAULT_BRANCH} WHERE branch_id IS NULL`,
  ),
];

/**
 * Older versions stored times with MySQL's NOW() in the server's own time zone,
 * while the app read them as UTC. These statements move those times to UTC.
 * They must run once only.
 */
const LEGACY_LOCAL_TIME_COLUMNS: Record<string, string[]> = {
  users: ["last_login_at", "created_at", "updated_at"],
  login_history: ["logged_in_at", "logged_out_at"],
  site_settings: ["created_at", "updated_at"],
  products: ["created_at", "updated_at"],
  customers: ["created_at", "updated_at"],
  sales: ["created_at"],
  sale_items: ["created_at"],
  stock_history: ["created_at"],
  expenses: ["created_at", "deleted_at"],
  due_payments: ["created_at"],
  sale_refunds: ["created_at"],
  sale_refund_items: ["created_at"],
  audit_logs: ["created_at"],
};

export const legacyTimesToUtcStatements = Object.entries(LEGACY_LOCAL_TIME_COLUMNS).map(
  ([table, columns]) =>
    `UPDATE ${table} SET ${columns
      .map((column) => `${column} = CONVERT_TZ(${column}, @@global.time_zone, '+00:00')`)
      .join(", ")}`,
);

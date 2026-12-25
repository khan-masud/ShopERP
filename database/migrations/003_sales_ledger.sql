-- Sale and refund amounts as they were when they happened, so a later refund does
-- not change the reports of the day the sale was made.
ALTER TABLE sales
  MODIFY COLUMN customer_phone VARCHAR(40) NULL,
  ADD COLUMN discount_amount DECIMAL(10,2) NOT NULL DEFAULT 0 AFTER discount_percent,
  ADD COLUMN vat_mode ENUM('inclusive', 'exclusive') NOT NULL DEFAULT 'inclusive' AFTER discount_amount,
  ADD COLUMN vat_percent DECIMAL(5,2) NOT NULL DEFAULT 0 AFTER vat_mode,
  ADD COLUMN vat_amount DECIMAL(10,2) NOT NULL DEFAULT 0 AFTER vat_percent,
  ADD COLUMN rounding_amount DECIMAL(10,2) NOT NULL DEFAULT 0 AFTER vat_amount,
  ADD COLUMN original_total DECIMAL(10,2) NULL AFTER total,
  ADD INDEX idx_sales_created_by (created_by, created_at);

ALTER TABLE sale_items
  ADD COLUMN original_quantity INT NULL AFTER quantity,
  ADD COLUMN net_total DECIMAL(10,2) NULL AFTER total;

ALTER TABLE sale_refunds
  ADD COLUMN vat_amount DECIMAL(10,2) NOT NULL DEFAULT 0 AFTER refund_amount,
  ADD COLUMN cash_returned DECIMAL(10,2) NULL AFTER vat_amount;

ALTER TABLE sale_refund_items
  ADD COLUMN net_total DECIMAL(10,2) NULL AFTER refund_total;

ALTER TABLE due_payments
  ADD COLUMN method VARCHAR(20) NOT NULL DEFAULT 'cash' AFTER amount,
  ADD INDEX idx_due_payments_created_at (created_at);

-- Every movement of money for a sale. Money returned to a customer is negative.
CREATE TABLE payment_entries (
  id CHAR(36) PRIMARY KEY,
  kind ENUM('sale', 'due', 'refund') NOT NULL,
  source_id VARCHAR(36) NOT NULL,
  sale_id BIGINT NULL,
  customer_id CHAR(36) NULL,
  method VARCHAR(20) NOT NULL DEFAULT 'cash',
  amount DECIMAL(10,2) NOT NULL,
  reference VARCHAR(100) NULL,
  created_by CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (sale_id) REFERENCES sales(id) ON DELETE CASCADE,
  FOREIGN KEY (customer_id) REFERENCES customers(id),
  FOREIGN KEY (created_by) REFERENCES users(id),
  UNIQUE KEY uniq_payment_entries_source (kind, source_id, method),
  INDEX idx_payment_entries_created_at (created_at),
  INDEX idx_payment_entries_sale_id (sale_id)
) ENGINE=InnoDB;

ALTER TABLE users
  ADD COLUMN deleted_at DATETIME NULL AFTER updated_at;

ALTER TABLE products
  MODIFY COLUMN category VARCHAR(60) NOT NULL;

ALTER TABLE site_settings
  ADD COLUMN vat_mode ENUM('inclusive', 'exclusive') NOT NULL DEFAULT 'inclusive' AFTER vat_percent,
  ADD COLUMN staff_max_discount_percent DECIMAL(5,2) NOT NULL DEFAULT 100 AFTER vat_mode;

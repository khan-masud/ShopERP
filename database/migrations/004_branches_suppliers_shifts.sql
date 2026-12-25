-- Goods sold by weight or volume need parts of a unit, down to a gram of a kilogram.
ALTER TABLE products
  MODIFY COLUMN stock DECIMAL(12,3) NOT NULL DEFAULT 0,
  MODIFY COLUMN min_stock DECIMAL(12,3) NOT NULL DEFAULT 0,
  ADD COLUMN allow_fraction TINYINT(1) NOT NULL DEFAULT 0 AFTER unit;

UPDATE products SET allow_fraction = 1
WHERE LOWER(TRIM(unit)) IN (
  'kg', 'kgs', 'kilo', 'kilogram', 'g', 'gm', 'gram', 'l', 'lt', 'ltr', 'liter', 'litre', 'ml',
  'm', 'meter', 'metre', 'ft', 'feet', 'gaj', 'yard', 'কেজি', 'গ্রাম', 'লিটার', 'মিটার', 'গজ', 'ফুট'
);

ALTER TABLE sale_items
  MODIFY COLUMN quantity DECIMAL(12,3) NOT NULL,
  MODIFY COLUMN original_quantity DECIMAL(12,3) NULL;

ALTER TABLE sale_refund_items
  MODIFY COLUMN quantity DECIMAL(12,3) NOT NULL;

ALTER TABLE site_settings
  MODIFY COLUMN low_stock_threshold DECIMAL(12,3) NOT NULL DEFAULT 10,
  ADD COLUMN language ENUM('en', 'bn') NOT NULL DEFAULT 'en' AFTER date_format,
  ADD COLUMN is_shift_required TINYINT(1) NOT NULL DEFAULT 0 AFTER is_pos_rounding_enabled;

CREATE TABLE branches (
  id CHAR(36) PRIMARY KEY,
  name VARCHAR(120) NOT NULL UNIQUE,
  phone VARCHAR(40) NULL,
  address VARCHAR(255) NULL,
  is_default TINYINT(1) NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- products.stock stays the total of all branches and always changes together with this.
CREATE TABLE branch_stock (
  branch_id CHAR(36) NOT NULL,
  product_id CHAR(36) NOT NULL,
  stock DECIMAL(12,3) NOT NULL DEFAULT 0,
  PRIMARY KEY (branch_id, product_id),
  INDEX idx_branch_stock_product_id (product_id),
  FOREIGN KEY (branch_id) REFERENCES branches(id),
  FOREIGN KEY (product_id) REFERENCES products(id)
) ENGINE=InnoDB;

ALTER TABLE users
  ADD COLUMN branch_id CHAR(36) NULL AFTER role,
  ADD FOREIGN KEY (branch_id) REFERENCES branches(id);

CREATE TABLE shifts (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  branch_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  -- Same as user_id while the shift is open, so a person can have only one.
  open_user_id CHAR(36) NULL,
  opening_cash DECIMAL(12,2) NOT NULL,
  opened_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  closed_at DATETIME NULL,
  closed_by CHAR(36) NULL,
  expected_cash DECIMAL(12,2) NULL,
  counted_cash DECIMAL(12,2) NULL,
  note VARCHAR(255) NULL,
  UNIQUE KEY uniq_shifts_open_user (open_user_id),
  INDEX idx_shifts_branch (branch_id, opened_at),
  INDEX idx_shifts_user (user_id, opened_at),
  FOREIGN KEY (branch_id) REFERENCES branches(id),
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (closed_by) REFERENCES users(id)
) ENGINE=InnoDB;

-- Cash put into or taken out of a drawer that is not a sale. Taken out is negative.
CREATE TABLE shift_cash_movements (
  id CHAR(36) PRIMARY KEY,
  shift_id BIGINT NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  reason VARCHAR(255) NOT NULL,
  expense_id CHAR(36) NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (shift_id) REFERENCES shifts(id),
  FOREIGN KEY (expense_id) REFERENCES expenses(id),
  FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB;

ALTER TABLE sales
  ADD COLUMN branch_id CHAR(36) NULL AFTER id,
  -- Set for a sale made without a connection, so sending it twice makes one sale.
  ADD COLUMN client_ref VARCHAR(60) NULL,
  ADD COLUMN is_offline TINYINT(1) NOT NULL DEFAULT 0,
  ADD UNIQUE KEY uniq_sales_client_ref (client_ref),
  ADD INDEX idx_sales_branch (branch_id, created_at),
  ADD FOREIGN KEY (branch_id) REFERENCES branches(id);

ALTER TABLE payment_entries
  ADD COLUMN branch_id CHAR(36) NULL AFTER source_id,
  ADD COLUMN shift_id BIGINT NULL AFTER branch_id,
  ADD INDEX idx_payment_entries_branch (branch_id, created_at),
  ADD FOREIGN KEY (branch_id) REFERENCES branches(id),
  ADD FOREIGN KEY (shift_id) REFERENCES shifts(id);

ALTER TABLE stock_history
  MODIFY COLUMN change_type ENUM('restock', 'sale', 'adjustment', 'transfer') NOT NULL,
  MODIFY COLUMN quantity_change DECIMAL(12,3) NOT NULL,
  MODIFY COLUMN quantity_before DECIMAL(12,3) NOT NULL,
  MODIFY COLUMN quantity_after DECIMAL(12,3) NOT NULL,
  ADD COLUMN branch_id CHAR(36) NULL AFTER id,
  ADD INDEX idx_stock_history_branch (branch_id, created_at),
  ADD FOREIGN KEY (branch_id) REFERENCES branches(id);

ALTER TABLE expenses
  ADD COLUMN branch_id CHAR(36) NULL AFTER id,
  ADD INDEX idx_expenses_branch (branch_id, expense_date),
  ADD FOREIGN KEY (branch_id) REFERENCES branches(id);

-- Earlier selling prices, so a sale made offline keeps the price the customer paid.
CREATE TABLE product_prices (
  id CHAR(36) PRIMARY KEY,
  product_id CHAR(36) NOT NULL,
  sell_price DECIMAL(10,2) NOT NULL,
  replaced_at DATETIME NOT NULL,
  INDEX idx_product_prices_product (product_id, replaced_at),
  FOREIGN KEY (product_id) REFERENCES products(id)
) ENGINE=InnoDB;

CREATE TABLE stock_transfers (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  from_branch_id CHAR(36) NOT NULL,
  to_branch_id CHAR(36) NOT NULL,
  note VARCHAR(255) NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_stock_transfers_created_at (created_at),
  FOREIGN KEY (from_branch_id) REFERENCES branches(id),
  FOREIGN KEY (to_branch_id) REFERENCES branches(id),
  FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE stock_transfer_items (
  id CHAR(36) PRIMARY KEY,
  transfer_id BIGINT NOT NULL,
  product_id CHAR(36) NOT NULL,
  product_name VARCHAR(191) NOT NULL,
  quantity DECIMAL(12,3) NOT NULL,
  FOREIGN KEY (transfer_id) REFERENCES stock_transfers(id),
  FOREIGN KEY (product_id) REFERENCES products(id)
) ENGINE=InnoDB;

-- due is what the shop owes: opening_due + goods received - goods returned - payments.
-- It is negative when the shop has paid in advance.
CREATE TABLE suppliers (
  id CHAR(36) PRIMARY KEY,
  name VARCHAR(191) NOT NULL UNIQUE,
  phone VARCHAR(40) NULL,
  address VARCHAR(255) NULL,
  note VARCHAR(500) NULL,
  opening_due DECIMAL(12,2) NOT NULL DEFAULT 0,
  due DECIMAL(12,2) NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE purchases (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  supplier_id CHAR(36) NOT NULL,
  branch_id CHAR(36) NOT NULL,
  status ENUM('ordered', 'partial', 'received', 'cancelled') NOT NULL DEFAULT 'ordered',
  order_total DECIMAL(12,2) NOT NULL,
  reference VARCHAR(100) NULL,
  expected_date DATE NULL,
  note VARCHAR(500) NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_purchases_supplier (supplier_id, created_at),
  INDEX idx_purchases_branch (branch_id, created_at),
  FOREIGN KEY (supplier_id) REFERENCES suppliers(id),
  FOREIGN KEY (branch_id) REFERENCES branches(id),
  FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE purchase_items (
  id CHAR(36) PRIMARY KEY,
  purchase_id BIGINT NOT NULL,
  line_no SMALLINT NOT NULL,
  product_id CHAR(36) NOT NULL,
  product_name VARCHAR(191) NOT NULL,
  quantity DECIMAL(12,3) NOT NULL,
  received_quantity DECIMAL(12,3) NOT NULL DEFAULT 0,
  returned_quantity DECIMAL(12,3) NOT NULL DEFAULT 0,
  unit_cost DECIMAL(10,2) NOT NULL,
  UNIQUE KEY uniq_purchase_items_product (purchase_id, product_id),
  FOREIGN KEY (purchase_id) REFERENCES purchases(id),
  FOREIGN KEY (product_id) REFERENCES products(id)
) ENGINE=InnoDB;

-- Goods that came in, or went back to the supplier. total is always positive.
CREATE TABLE purchase_receipts (
  id CHAR(36) PRIMARY KEY,
  purchase_id BIGINT NOT NULL,
  supplier_id CHAR(36) NOT NULL,
  branch_id CHAR(36) NOT NULL,
  kind ENUM('receive', 'return') NOT NULL,
  total DECIMAL(12,2) NOT NULL,
  note VARCHAR(255) NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_purchase_receipts_supplier (supplier_id, created_at),
  INDEX idx_purchase_receipts_created_at (created_at),
  FOREIGN KEY (purchase_id) REFERENCES purchases(id),
  FOREIGN KEY (supplier_id) REFERENCES suppliers(id),
  FOREIGN KEY (branch_id) REFERENCES branches(id),
  FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE purchase_receipt_items (
  id CHAR(36) PRIMARY KEY,
  receipt_id CHAR(36) NOT NULL,
  purchase_item_id CHAR(36) NOT NULL,
  product_id CHAR(36) NOT NULL,
  product_name VARCHAR(191) NOT NULL,
  quantity DECIMAL(12,3) NOT NULL,
  unit_cost DECIMAL(10,2) NOT NULL,
  total DECIMAL(12,2) NOT NULL,
  FOREIGN KEY (receipt_id) REFERENCES purchase_receipts(id),
  FOREIGN KEY (purchase_item_id) REFERENCES purchase_items(id),
  FOREIGN KEY (product_id) REFERENCES products(id)
) ENGINE=InnoDB;

-- Money given to a supplier. Money the supplier gives back is negative.
CREATE TABLE supplier_payments (
  id CHAR(36) PRIMARY KEY,
  supplier_id CHAR(36) NOT NULL,
  purchase_id BIGINT NULL,
  branch_id CHAR(36) NOT NULL,
  -- Set when the cash came out of a cashier's drawer.
  shift_id BIGINT NULL,
  method VARCHAR(20) NOT NULL DEFAULT 'cash',
  amount DECIMAL(12,2) NOT NULL,
  reference VARCHAR(100) NULL,
  note VARCHAR(255) NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_supplier_payments_supplier (supplier_id, created_at),
  INDEX idx_supplier_payments_created_at (created_at),
  FOREIGN KEY (supplier_id) REFERENCES suppliers(id),
  FOREIGN KEY (purchase_id) REFERENCES purchases(id),
  FOREIGN KEY (branch_id) REFERENCES branches(id),
  FOREIGN KEY (shift_id) REFERENCES shifts(id),
  FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB;

INSERT IGNORE INTO role_permissions (role, module_key, can_view, can_add, can_edit, can_delete)
VALUES
('staff', 'suppliers', 0, 0, 0, 0),
('staff', 'shifts', 1, 1, 0, 0);

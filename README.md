# ShopERP: open-source POS and inventory software for shops in Bangladesh

[বাংলায় পড়ুন](README.bn.md) | [Project page](https://khan-masud.github.io/ShopERP/) | [Report an issue](https://github.com/khan-masud/ShopERP/issues)

[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Next.js 16](https://img.shields.io/badge/Next.js-16-black)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6)](https://www.typescriptlang.org/)
[![MySQL 8](https://img.shields.io/badge/MySQL-8.0-4479a1)](https://www.mysql.com/)

**ShopERP is a free, self-hosted point of sale (POS) and ERP system for a single retail shop.** It records sales, tracks stock, keeps each customer's due balance (baki), logs expenses and produces reports. It uses the taka sign (৳), the Asia/Dhaka timezone and DD-MM-YYYY dates by default, and all three can be changed in settings. It is built with Next.js, TypeScript and MySQL and released under the MIT license.

![ShopERP point of sale screen with a product grid, a cart and a due amount in taka](docs/assets/pos.webp)

*Screenshots show demo data.*

## Contents

- [What it does](#what-it-does)
- [Screenshots](#screenshots)
- [Install](#install)
- [Settings file](#settings-file)
- [Update](#update)
- [Current limits](#current-limits)
- [FAQ](#faq)
- [Tech stack](#tech-stack)
- [Security](#security)
- [Backup and restore](#backup-and-restore)
- [API endpoints](#api-endpoints)
- [Project structure](#project-structure)
- [Contributing](#contributing)
- [License and author](#license-and-author)

## What it does

| Module | What you can do |
| :--- | :--- |
| Point of sale | Scan a barcode or search by name, sell with or without a customer phone number, give a discount, hold a sale and return to it, print a receipt |
| Payments | Take full, partial or no payment, split a bill between cash, bKash, Nagad, Rocket, card and bank, and see the total for each method |
| VAT | Set a VAT rate that is included in prices or added to the bill, and optionally round bills to a whole taka |
| Customer dues (baki) | Record unpaid amounts against a phone number, collect payments later, apply them to one sale or to the oldest dues first |
| Stock | Reduce stock automatically on each sale, restock or adjust with a note, see every movement with before and after quantities |
| Products | Store buy price, sell price, SKU, unit, supplier, minimum stock and expiry date, use your own categories, print barcode labels, and list items that expire within 30 days |
| Sales history | Find any invoice, collect its due, refund some or all items and return them to stock |
| Expenses | Log rent, electricity, salary, purchase, transport and other costs |
| Reports | Selling, due, stock, expense, customer, profit and payment reports by date range, printed or exported to Excel (.xlsx) or PDF |
| Analytics | Daily and monthly charts for sales, profit, dues and expenses, plus product rankings |
| Staff | Create staff logins, set view, add, edit and delete permission for each module, limit staff discounts, compare sales by staff member |
| Audit log | See who changed what, when and from which IP address |
| Backup | Download an encrypted copy of the database, keep snapshots on the server, or run backups on a schedule |

## Screenshots

| Customer dues | Stock ledger |
| :---: | :---: |
| ![Customer list with due balances and a form to collect a due payment](docs/assets/customers.webp) | ![Stock levels next to a log of every stock movement](docs/assets/stock.webp) |
| **Sales history** | **Analytics** |
| ![Sales list with paid and due invoices and a refund panel](docs/assets/sales.webp) | ![Charts of daily sales and monthly profit](docs/assets/analytics.webp) |

## Install

You need **Node.js 20.9 or newer** and **MySQL 8.0**.

1. Get the code and install packages.

   ```bash
   git clone https://github.com/khan-masud/ShopERP.git
   cd ShopERP
   npm install
   ```

2. Create an empty database in MySQL.

   ```sql
   CREATE DATABASE shoperp CHARACTER SET utf8mb4;
   ```

3. Create a file named `.env.local` in the project folder. Use your own values for the passwords and secrets.

   ```env
   APP_URL=http://localhost:3000

   DB_HOST=localhost
   DB_PORT=3306
   DB_USER=root
   DB_PASSWORD=your_mysql_password
   DB_NAME=shoperp

   # Two different random strings, at least 32 characters each
   JWT_ACCESS_SECRET=
   JWT_REFRESH_SECRET=

   # A third one, used to encrypt backups. Keep a copy outside this computer
   BACKUP_ENCRYPTION_KEY=

   # The first admin account
   SEED_ADMIN_NAME=Shop Owner
   SEED_ADMIN_EMAIL=you@example.com
   SEED_ADMIN_PASSWORD=choose_a_long_password
   ```

   Run this three times to generate the three secrets:

   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

4. Create the tables and the admin account.

   ```bash
   npm run db:apply
   npm run db:seed
   ```

5. Optional: add 30 sample products.

   ```bash
   npm run db:demo-products
   ```

6. Start the app, open <http://localhost:3000> and sign in with the admin email and password you chose.

   ```bash
   npm run dev
   ```

For daily use in a shop, run the production build:

```bash
npm run build
```

```bash
npm start
```

### Install with Docker

Copy `.env.example` to `.env`, set `DB_PASSWORD`, the three secrets and the `SEED_ADMIN_` values, and then run:

```bash
docker compose up -d --build
```

```bash
docker compose run --rm migrate npm run db:seed
```

## Settings file

`.env.example` lists every setting. These matter most:

| Setting | When you need it |
| :--- | :--- |
| `APP_URL` | The address people type to open the app, for example `https://shop.example.com` or `http://192.168.0.10:3000`. With an `http://` address, sign-in works over your shop network without HTTPS. |
| `ALLOWED_ORIGINS` | More addresses for the same app, separated by commas |
| `BACKUP_ENCRYPTION_KEY` | Always. It encrypts backups, so changing the sign-in secrets does not lock you out of them |
| `STORAGE_DIR` | To keep snapshots and uploaded pictures in another folder. The default is `storage` in the project folder |
| `TRUSTED_PROXY_HOPS` | When more than one reverse proxy stands in front of the app |
| `DB_SSL` | `true` when MySQL is on another computer and offers TLS with a trusted certificate |
| `DB_ALLOW_PUBLIC_KEY_RETRIEVAL` | `true` when MySQL is on another computer in a private network without TLS |

Use HTTPS when the app can be reached from the internet.

## Update

Download a backup first. Stop the app, get the new code, and then run:

```bash
npm install
```

```bash
npm run db:apply
```

```bash
npm run build
```

`npm run db:apply` brings a database of any earlier version up to date and keeps your data, settings and staff permissions. It is safe to run again. Start the app when it has finished.

## Current limits

Version 1.0.0 does not include the following. Check this list before you choose ShopERP for your shop.

- One shop only. There is no multi-branch or multi-warehouse support.
- No direct connection to bKash, Nagad or card machines. You choose the method and type in the amount and transaction number.
- No offline mode. The browser must be able to reach the server, though the server can be a computer inside your shop.
- A sale on due needs a customer phone number. A sale paid in full does not.
- No supplier accounts or purchase orders. The supplier is a name on the product.
- Whole-number quantities only, so loose goods sold as 0.5 kg need a workaround such as selling in grams.
- Loyalty points are collected but cannot be spent yet.
- One admin account. Everyone else signs in as staff.
- The interface is in English. Product and customer names can be in Bangla, and a report with Bangla text is saved as PDF through the browser's print window.

## FAQ

### Is ShopERP free?

Yes. ShopERP is released under the MIT license, so you can use, change and sell it, including for commercial work, as long as you keep the license notice. You pay only for your own computer or hosting.

### Can ShopERP replace a baki khata (due ledger)?

It covers the same job. Each due is stored against the customer's phone number, linked to the sale it came from. When the customer pays, ShopERP reduces the balance and keeps the payment in their history.

### Does ShopERP work with a barcode scanner?

Yes, with a scanner that types like a keyboard and presses Enter, which most USB scanners do. Save the barcode number as the product's SKU, and each scan adds the product to the cart. You can also print Code 128 labels from the products page.

### Can it print receipts?

Yes. After a sale, ShopERP opens the browser's print dialog with a narrow receipt that shows your shop name, phone and address. It prints to any printer your computer already uses.

### Does it need the internet?

Not for daily use if the server and MySQL run on a computer in your shop. You need the internet to install it, and the production build downloads fonts.

### Which kinds of shop does it suit?

Grocery, super shop, stationery, cosmetics and similar shops that sell by piece or pack. You can type your own product categories.

## Tech stack

| Layer | Technology |
| :--- | :--- |
| App | Next.js 16 (App Router), React 19, TypeScript 5 |
| Styling | Tailwind CSS 4 |
| Data | MySQL 8.0 through `mysql2` |
| Client data | TanStack Query 5, React Hook Form |
| Validation | Zod 4 |
| Sign-in | JSON Web Tokens in HTTP-only cookies, passwords hashed with bcrypt |
| Charts and export | Recharts, `write-excel-file`, jsPDF |

## Security

- Sign-in tokens are kept in `httpOnly`, `SameSite=Strict` cookies and marked `Secure` in production.
- The API checks the signed-in user on every request, and the relevant module permission or admin role where one applies.
- Sales, refunds and due payments run inside database transactions.
- A sign-in is renewed while the app is in use and ends after 7 days without use. Signing out, changing a password or removing a staff member ends it at once.
- Repeated wrong passwords are limited per account and per address.
- Only an admin can download, restore or delete backups.

Found a security problem? Please contact the author privately instead of opening a public issue.

## Backup and restore

Backups contain every table and are encrypted with AES-256-GCM. The key is `BACKUP_ENCRYPTION_KEY`, or your two JWT secrets when it is not set. **Keep a copy of it outside the shop's computer**, because a backup cannot be opened without it. You can also give a download its own password, and then it opens on any server.

Uploaded logos are not part of a backup. Copy the `storage` folder as well to keep them.

Restoring replaces the current data and signs everyone out. The current data is saved to a snapshot first, and nothing changes if the restore fails.

To back up on a schedule, run this from cron or Task Scheduler. It saves a snapshot and keeps the newest 14, or the number in `BACKUP_KEEP`:

```bash
npm run db:backup
```

A snapshot on the same computer does not help when its disk fails, so copy the files to another place too.

## API endpoints

All endpoints return JSON and, apart from sign-in, token refresh and the health check, need a signed-in user.

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `POST` | `/api/auth/login` | Sign in |
| `GET` | `/api/products` | List and search products |
| `POST` | `/api/sales/checkout` | Create a sale |
| `POST` | `/api/sales/[saleId]/refund` | Refund items from a sale |
| `POST` | `/api/sales/[saleId]/due-payment` | Collect the due on one sale |
| `POST` | `/api/customers/phone/[phone]/due-payment` | Collect a customer's due |
| `POST` | `/api/stock` | Restock or adjust a product |
| `GET` | `/api/reports/range` | Totals and trends for a date range |
| `GET` | `/api/health` | Shows whether the app can reach its database, for monitoring |

## Project structure

```text
app/(auth)/login     Sign-in page
app/(dashboard)/     POS, products, stock, customers, sales, reports and admin pages
app/api/             API routes
components/          Shared interface components
database/migrations/ MySQL schema
docs/                Project page and screenshots
lib/server/          Database, sign-in, permissions and backup code
scripts/             Schema, admin, demo product and backup scripts
tests/               Unit, integration and smoke tests
```

## Contributing

Bug reports and pull requests are welcome in English or Bangla. Before you open a pull request, run:

```bash
npm run lint
```

```bash
npm run typecheck
```

```bash
npm test
```

```bash
npm run build
```

```bash
npm run test:integration
```

The integration tests need MySQL and delete everything in the database they use. Create an empty one named `shoperp_test`, or set `TEST_DB_NAME` to another name that ends in `_test`.

## License and author

ShopERP is available under the [MIT license](LICENSE). It is developed by [Abdullah Al Masud](https://github.com/khan-masud).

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
| Point of sale | Search by product name or SKU, filter by category, give a discount, take full, partial or no payment, print a receipt |
| Customer dues (baki) | Record unpaid amounts against a phone number, collect payments later, apply them to one sale or to the oldest dues first |
| Stock | Reduce stock automatically on each sale, restock or adjust with a note, see every movement with before and after quantities |
| Products | Store buy price, sell price, SKU, unit, supplier, minimum stock and expiry date, and list items that expire within 30 days |
| Sales history | Find any invoice, collect its due, refund some or all items and return them to stock |
| Expenses | Log rent, electricity, salary, purchase, transport and other costs |
| Reports | Selling, due, stock, expense, customer and profit reports by date range, exported to Excel (.xlsx) or PDF |
| Analytics | Daily and monthly charts for sales, profit, dues and expenses, plus product rankings |
| Staff | Create staff logins, set view, add, edit and delete permission for each module, compare sales by staff member |
| Audit log | See who changed what, when and from which IP address |
| Backup | Download an encrypted copy of the database or keep snapshots on the server |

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
   NEXT_PUBLIC_BASE_URL=http://localhost:3000

   DB_HOST=localhost
   DB_PORT=3306
   DB_USER=root
   DB_PASSWORD=your_mysql_password
   DB_NAME=shoperp

   # Two different random strings, at least 32 characters each
   JWT_ACCESS_SECRET=
   JWT_REFRESH_SECRET=

   # The first admin account
   SEED_ADMIN_NAME=Shop Owner
   SEED_ADMIN_EMAIL=you@example.com
   SEED_ADMIN_PASSWORD=choose_a_long_password
   ```

   Run this twice to generate the two secrets:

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

For a production build, run `npm run build` and then `npm start`. The database must be running during the build.

`npm run db:apply` resets staff permissions to their defaults, so check the permissions page if you run it again on an existing shop.

## Current limits

Version 1.0.0 does not include the following. Check this list before you choose ShopERP for your shop.

- One shop only. There is no multi-branch or multi-warehouse support.
- No VAT or tax calculation.
- No bKash, Nagad or card integration. You type in the amount received.
- No offline mode. The browser must be able to reach the server, though the server can be a computer inside your shop.
- Every sale needs a customer phone number.
- Whole-number quantities only, so loose goods sold as 0.5 kg need a workaround such as selling in grams.
- The interface is in English.
- Gross profit is calculated before sale discounts are taken off.
- Saving data currently works only when you open the app at `localhost`. Other addresses are rejected by the request origin check.

## FAQ

### Is ShopERP free?

Yes. ShopERP is released under the MIT license, so you can use, change and sell it, including for commercial work, as long as you keep the license notice. You pay only for your own computer or hosting.

### Can ShopERP replace a baki khata (due ledger)?

It covers the same job. Each due is stored against the customer's phone number, linked to the sale it came from. When the customer pays, ShopERP reduces the balance and keeps the payment in their history.

### Does ShopERP work with a barcode scanner?

Only partly. A scanner that types like a keyboard can fill the search box, so it finds a product whose SKU matches the barcode. You still click the product to add it to the cart.

### Can it print receipts?

Yes. After a sale, ShopERP opens the browser's print dialog with a narrow receipt that shows your shop name, phone and address. It prints to any printer your computer already uses.

### Does it need the internet?

Not for daily use if the server and MySQL run on a computer in your shop. You need the internet to install it, and the production build downloads fonts.

### Which kinds of shop does it suit?

Grocery, super shop, stationery, cosmetics and similar shops that sell by piece or pack. The built-in product categories are Food, Beverages, Cleaning, Personal Care, Snacks, Household and Other.

## Tech stack

| Layer | Technology |
| :--- | :--- |
| App | Next.js 16 (App Router), React 19, TypeScript 5 |
| Styling | Tailwind CSS 4 |
| Data | MySQL 8.0 through `mysql2` |
| Client data | TanStack Query 5, React Hook Form |
| Validation | Zod 4 |
| Sign-in | JSON Web Tokens in HTTP-only cookies, passwords hashed with bcrypt |
| Charts and export | Recharts, SheetJS (`xlsx`), jsPDF |

## Security

- Sign-in tokens are kept in `httpOnly`, `SameSite=Strict` cookies and marked `Secure` in production.
- The API checks the signed-in user on every request, and the relevant module permission or admin role where one applies.
- Sales, refunds and due payments run inside database transactions.
- A session lasts 30 minutes by default. Change it with `ACCESS_TOKEN_TTL`.

Found a security problem? Please contact the author privately instead of opening a public issue.

## Backup and restore

Backups contain every table and are encrypted with AES-256-GCM. Without a password of your own, the key comes from your two JWT secrets, so **keep a copy of those secrets**: a backup cannot be opened after they change.

Restoring replaces the current data. Try a restore on a separate database first, and download a fresh backup before you restore on your live shop.

## API endpoints

All endpoints return JSON and, apart from login and token refresh, need a signed-in user.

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

## Project structure

```text
app/(auth)/login     Sign-in page
app/(dashboard)/     POS, products, stock, customers, sales, reports and admin pages
app/api/             API routes
components/          Shared interface components
database/migrations/ MySQL schema (17 tables)
docs/                Project page and screenshots
lib/server/          Database, sign-in, permissions and backup code
scripts/             Schema, admin and demo product scripts
tests/smoke/         API smoke tests
```

## Contributing

Bug reports and pull requests are welcome in English or Bangla. Before you open a pull request, run:

```bash
npx tsc --noEmit
```

```bash
npm run lint
```

## License and author

ShopERP is available under the [MIT license](LICENSE). It is developed by [Abdullah Al Masud](https://github.com/khan-masud).

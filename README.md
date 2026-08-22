<div align="center">

# 🛒 ShopERP

### Enterprise-Grade Retail Point of Sale (POS), Inventory & Financial ERP System

[![Next.js](https://img.shields.io/badge/Next.js-15.1.7-black?style=for-the-badge&logo=next.js&logoColor=white)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19.0.0-61dafb?style=for-the-badge&logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7.3-3178c6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![TailwindCSS](https://img.shields.io/badge/TailwindCSS-3.4.17-38bdf8?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![MySQL](https://img.shields.io/badge/MySQL-8.0+-4479a1?style=for-the-badge&logo=mysql&logoColor=white)](https://www.mysql.com/)
[![Security](https://img.shields.io/badge/Security-AES--256--GCM-emerald?style=for-the-badge&logo=auth0&logoColor=white)](#security-architecture)
[![License](https://img.shields.io/badge/License-MIT-blue?style=for-the-badge)](LICENSE)

<p align="center">
  A high-performance, security-first ERP and Point of Sale (POS) application architected for modern retail businesses, grocery chains, supermarkets, and wholesale distributors. Powered by Next.js 15 App Router, React 19, MySQL, and military-grade AES-256-GCM encrypted database backups.
</p>

</div>

---

## 📑 Table of Contents

- [Technical Architecture](#-technical-architecture)
- [Key Features & Capabilities](#-key-features--capabilities)
- [Technology Stack](#-technology-stack)
- [Directory Architecture](#-directory-architecture)
- [Getting Started](#-getting-started)
  - [Prerequisites](#prerequisites)
  - [Environment Setup](#environment-setup)
  - [Database Migration & Seed](#database-migration--seed)
  - [Development Server](#development-server)
- [Security Architecture](#-security-architecture)
- [Backup & Disaster Recovery](#-backup--disaster-recovery)
- [API Endpoints Overview](#-api-endpoints-overview)
- [License & Author](#-license--author)

---

## 🏛️ Technical Architecture

ShopERP is engineered for high-throughput transactional consistency, zero memory leaks, and sub-millisecond route resolution. All write operations (Checkout, Refunds, Customer Due Repayments, Inventory Adjustments) are bound within atomic ACID database transactions.

```text
+-------------------------------------------------------------------------------+
|                            ShopERP Client (Next.js 15)                        |
|  [ POS Terminal ]    [ Inventory Ledger ]    [ Customer CRM ]    [ Analytics ]|
+---------------------------------------+---------------------------------------+
                                        |
                                        v
+-------------------------------------------------------------------------------+
|                       API Route Handlers & Server Guards                      |
|   - Server-Side Page Guards (RBAC)        - Idempotency Deduplication Key     |
|   - HTTP-Only JWT Cookie Rotation         - Input Validation (Zod Schemas)    |
+---------------------------------------+---------------------------------------+
                                        |
                                        v
+-------------------------------------------------------------------------------+
|                      Enterprise Database & Storage Engine                     |
|  +--------------------+   +--------------------+   +-----------------------+  |
|  | MySQL Database     |   | Immutable Audit Log|   | AES-256-GCM Encrypted |  |
|  | 17 Relational Tbls |   | Mutation Trail     |   | Backup Snapshot Vault |  |
|  +--------------------+   +--------------------+   +-----------------------+  |
+-------------------------------------------------------------------------------+
```

---

## 🚀 Key Features & Capabilities

### ⚡ Lightning-Fast Point of Sale (POS)
- **Real-Time Barcode & SKU Scanning**: Instant product search with zero debounce latency.
- **Dynamic Cart Management**: Line-item discounts, custom VAT/tax calculation, and cash/due split billing.
- **Instant Thermal Invoicing**: Print-ready 80mm/58mm thermal receipts and PDF generation.
- **Customer Due Tagging**: Seamless checkout debt tagging linked to customer CRM profiles.

### 📦 Live Inventory & Stock Movement Ledger
- **Automated Stock Tracking**: Real-time decrement on checkout and increment on product returns/restocks.
- **Restock & Audit Logs**: Detailed change-reason tracking (Restock, Damage Adjustment, Customer Return).
- **Low Stock & Expiry Alerts**: Visual warning badges and threshold monitoring.

### 👥 Customer CRM & Due Recovery Ledger
- **Customer Profiles & History**: Comprehensive customer purchase timelines and debt records.
- **1-Click Due Repayment**: Instant payment logging with automatic customer balance updates.
- **Customer Segmentation**: Categorize customers into *Regular*, *VIP*, or *Wholesale* tiers.

### 📊 Business Analytics & Executive Reports
- **Real-Time Profitability**: Gross profit, net margins, sales momentum, and expense distribution.
- **Export Engine**: Export detailed financial summaries to **Excel (.xlsx)**, **PDF**, or raw CSV.
- **Trend Grouping**: Granular aggregation by Day, Week, Month, or Custom Date Ranges.

### 🛡️ Role-Based Access Control (RBAC Matrix)
- **Granular Permission Controls**: Independent `View`, `Add`, `Edit`, and `Delete` permissions per module.
- **Server-Side Route Security**: Instant redirect for unauthorized page views.
- **API Guarding**: Every backend endpoint verifies module permissions via `assertPermission`.

### 🔒 Military-Grade Encrypted Backup & Restore
- **1-Click Full Export**: Full database snapshots encrypted with **AES-256-GCM** and **SHA-256 Checksums**.
- **Automated Safety Snapshot**: Automatic pre-restore snapshot captured before any rollback.
- **1-Click Rollback**: Instant server snapshot restoration with ACID database transaction safety.

---

## 💻 Technology Stack

| Layer | Technology | Description |
| :--- | :--- | :--- |
| **Frontend Framework** | [Next.js 15](https://nextjs.org/) | App Router, Server Components & React 19 |
| **Language** | [TypeScript 5](https://www.typescriptlang.org/) | Strict Type Safety & Compile-time validation |
| **Styling** | [TailwindCSS 3](https://tailwindcss.com/) | Custom Enterprise Design System |
| **State Management** | [TanStack React Query](https://tanstack.com/query) + [Zustand](https://zustand-demo.pmnd.rs/) | Server Cache Invalidation & Client State |
| **Database** | [MySQL 8.0+](https://www.mysql.com/) / MariaDB | Relational Database with Foreign Key Constraints |
| **Database Driver** | [mysql2](https://github.com/sidorares/node-mysql2) | High-performance pooled connection driver |
| **Authentication** | [Jose](https://github.com/panva/jose) | JWT Access & Refresh Token Rotation |
| **Encryption** | Node.js Crypto (`aes-256-gcm`) | Cryptographic Key Derivation via `scrypt` |
| **Validation** | [Zod 3](https://zod.dev/) | Schema Validation on all API boundaries |
| **Icons** | [Lucide React](https://lucide.dev/) | Modern Feather-style SVG Icon Set |

---

## 📂 Directory Architecture

```text
shoperp/
├── app/
│   ├── (auth)/
│   │   └── login/                 # Authentication & Session Login Page
│   ├── (dashboard)/
│   │   ├── dashboard/             # Executive Overview Dashboard
│   │   ├── pos/                   # Point of Sale Terminal
│   │   ├── products/              # Product Catalog Management
│   │   ├── stock/                 # Inventory & Stock Movement Ledger
│   │   ├── customers/             # Customer CRM & Due Debt Ledger
│   │   ├── sales/                 # Invoices & Transaction History
│   │   ├── expenses/              # Expense Tracker & Ledger
│   │   ├── reports/               # Financial Reports & Data Exports
│   │   ├── analytics/             # Business Performance Intelligence
│   │   ├── backup/                # AES-256-GCM Encrypted Backup & Restore
│   │   ├── audit/                 # Security Mutation Audit Trail
│   │   ├── permissions/           # Role-Based Permission Matrix (RBAC)
│   │   ├── users/                 # Staff User Accounts
│   │   ├── staff-summary/         # Staff Performance Summary
│   │   └── settings/              # Shop Branding & Currency Settings
│   └── api/                       # Secured REST API Endpoints
├── components/
│   ├── common/                    # AppVersion, Badges, Brand Components
│   ├── layout/                    # Sidebar, Topbar, DashboardShell
│   └── ui/                        # Button, Card, Modal, StatCard, Badge
├── database/
│   ├── migrations/                # MySQL Schema Definitions (001_init.sql)
│   └── seed.sql                   # Database Seeder Scripts
├── lib/
│   ├── server/                    # DB Pool, Auth, Permissions, Backup Engine
│   ├── utils.ts                   # Formatting & Utility Functions
│   └── version.ts                 # Centralized Version Configuration
├── storage/
│   └── backups/                   # Encrypted .shoperp Snapshot Storage
└── package.json                   # Project Manifest & Scripts
```

---

## 🏁 Getting Started

### Prerequisites

- **Node.js**: `v20.x` or `v22.x` (LTS recommended)
- **MySQL**: `v8.0+` or **MariaDB** `v10.5+`
- **Package Manager**: `npm`, `pnpm`, or `yarn`

### Environment Setup

Clone the repository and copy the environment template:

```bash
git clone https://github.com/khan-masud/ShopERP.git
cd ShopERP
cp .env.example .env.local
```

Configure your `.env.local` with your MySQL credentials and JWT secrets:

```env
NODE_ENV=development
APP_URL=http://localhost:3000

# Database Configuration
DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=your_password
DB_NAME=shoperp

# Connection Pool Settings
DB_POOL_LIMIT=10
DB_CONNECT_TIMEOUT_MS=10000

# JWT Security Secrets (Use min 32 characters in production)
JWT_ACCESS_SECRET=your-secure-access-token-secret-key-32-chars
JWT_REFRESH_SECRET=your-secure-refresh-token-secret-key-32-chars
ACCESS_TOKEN_TTL=30m
REFRESH_TOKEN_TTL=7d
```

### Database Migration & Seed

Run the database setup script to create all 17 tables and seed the default admin account:

```bash
# 1. Install dependencies
npm install

# 2. Apply MySQL Schema
npm run db:apply

# 3. Seed Default Administrator & Initial Roles
npm run db:seed

# 4. (Optional) Seed 30 Realistic Demo Products across all categories
npm run db:demo-products
```

### Development Server

Start the local Next.js development server:

```bash
npm run dev
```

Visit **[http://localhost:3000](http://localhost:3000)** in your browser.

- **Default Admin Email**: `admin@shop.com`
- **Default Admin Password**: `Admin123456!`

---

## 🛡️ Security Architecture

ShopERP is designed adhering to zero-trust principles:

- **HTTP-Only Cookies**: JWT tokens are stored exclusively in secure, `httpOnly`, `SameSite=Strict` cookies.
- **Refresh Token Rotation**: Each refresh token is hashed via `SHA-256` and stored in the database. Token reuse triggers instant revocation of all active sessions.
- **Brute-Force Protection**: IP-based and account-based rate limiting with automatic cooldown periods.
- **Idempotency Protection**: Financial mutations accept an `idempotency-key` to prevent accidental double charges.
- **Immutable Audit Logging**: Every `CREATE`, `UPDATE`, and `DELETE` operation records the actor ID, IP address, timestamp, and mutation diff.

---

## 🔐 Backup & Disaster Recovery

ShopERP includes a built-in cryptographic disaster recovery vault:

- **Algorithm**: `AES-256-GCM` with `scrypt` key derivation.
- **Tamper Verification**: SHA-256 hash payload verification before decompression.
- **Safety Barrier**: Automatic pre-restore snapshot (`shoperp_backup_...shoperp`) created before any table modification.
- **Restore Guard**: Irreversible rollback confirmation modal requiring explicit typed verification.

---

## 🔌 API Endpoints Overview

| Method | Endpoint | Description | Permission |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/login` | Authenticate user & issue JWT cookies | Public |
| `POST` | `/api/auth/logout` | Revoke session tokens & clear cookies | Authenticated |
| `GET` | `/api/pos/products` | Retrieve active products with live inventory | `sales:view` |
| `POST` | `/api/sales/checkout` | Process order, decrement stock & issue receipt | `sales:add` |
| `POST` | `/api/sales/[id]/refund` | Process return and increment inventory | `sales:edit` |
| `POST` | `/api/customers/due-payment` | Log debt collection & update balance | `customers:edit` |
| `GET` | `/api/reports/overview` | Generate executive financial summary | `reports:view` |
| `GET` | `/api/backup/export` | Download AES-256 encrypted database backup | `backup:add` |
| `POST` | `/api/backup/restore` | Restore database from archive or snapshot | `backup:edit` |
| `PUT` | `/api/permissions` | Update staff role permission matrix | Admin Only |

---

## 📄 License & Author

Developed with ❤️ by **[Abdullah Al Masud](https://github.com/khan-masud)**.

This project is licensed under the **MIT License** - see the [LICENSE](LICENSE) file for details.

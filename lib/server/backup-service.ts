import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import { promisify } from "util";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import type { NextRequest } from "next/server";
import { logAudit } from "@/lib/server/audit";
import { getPool, withTransaction } from "@/lib/server/db";
import { appEnv } from "@/lib/server/env";
import { ApiError } from "@/lib/server/errors";
import type { SessionUser } from "@/lib/server/require-user";
import {
  branchBackfillStatements,
  ledgerBackfillStatements,
  legacyTimesToUtcStatements,
} from "@/lib/server/schema/backfill";
import { storagePath } from "@/lib/server/storage";
import { APP_VERSION } from "@/lib/version";

type Row = Record<string, unknown>;

export interface BackupMetadata {
  platform: string;
  version: string;
  schemaVersion: string;
  createdAt: string;
  createdBy?: {
    id: string;
    email: string;
    name: string;
  };
  tableStats: Record<string, number>;
  totalRecords: number;
  checksum: string;
}

export interface BackupPayload {
  metadata: BackupMetadata;
  tables: Record<string, Row[]>;
}

export interface EncryptedBackupArchive {
  format: "SHOPERP_ENCRYPTED_ARCHIVE_V1";
  algorithm: "aes-256-gcm";
  kdf: "scrypt";
  salt: string; // hex
  iv: string; // hex
  authTag: string; // hex
  isPasswordProtected: boolean;
  createdAt: string;
  createdBy?: string;
  version: string;
  totalRecords: number;
  tableStats: Record<string, number>;
  payload: string; // base64 ciphertext, last so the header can be read on its own
}

export interface SnapshotSummary {
  filename: string;
  fileSizeBytes: number;
  formattedSize: string;
  createdAt: string;
  createdBy?: string;
  version: string;
  totalRecords: number;
  tableStats: Record<string, number>;
  isSafetySnapshot?: boolean;
  isEncrypted: boolean;
  isPasswordProtected: boolean;
}

const ARCHIVE_FORMAT = "SHOPERP_ENCRYPTED_ARCHIVE_V1";

/** Backups made before this version have local times and no payment ledger. */
const LEGACY_SCHEMA_VERSION = "1.0.0";
const SCHEMA_VERSION = "3.0.0";
/** Every version that can still be restored, oldest first. */
const SCHEMA_VERSIONS = [LEGACY_SCHEMA_VERSION, "2.0.0", SCHEMA_VERSION];

/** Parents come before the tables that point to them. */
export const BACKUP_TABLES_ORDER = [
  "site_settings",
  "role_permissions",
  "branches",
  "users",
  "login_history",
  "products",
  "product_prices",
  "branch_stock",
  "customers",
  "suppliers",
  "shifts",
  "sales",
  "sale_items",
  "stock_history",
  "expenses",
  "due_payments",
  "sale_refunds",
  "sale_refund_items",
  "payment_entries",
  "shift_cash_movements",
  "stock_transfers",
  "stock_transfer_items",
  "purchases",
  "purchase_items",
  "purchase_receipts",
  "purchase_receipt_items",
  "supplier_payments",
  "audit_logs",
] as const;

/** Sign-in and retry state. It is never copied, and a restore clears it. */
const EPHEMERAL_TABLES = ["user_refresh_tokens", "auth_login_attempts", "idempotency_keys"] as const;

/** The version that added each table. An older backup is complete without it. */
const TABLE_ADDED_IN: Record<string, string> = {
  payment_entries: "2.0.0",
  ...Object.fromEntries(
    [
      "branches",
      "product_prices",
      "branch_stock",
      "suppliers",
      "shifts",
      "shift_cash_movements",
      "stock_transfers",
      "stock_transfer_items",
      "purchases",
      "purchase_items",
      "purchase_receipts",
      "purchase_receipt_items",
      "supplier_payments",
    ].map((table) => [table, SCHEMA_VERSION]),
  ),
};

const SAFETY_PREFIX = "safety_pre_restore";
const SNAPSHOT_NAME = /^[A-Za-z0-9_-]+\.(shoperp|json)$/;
const INSERT_BATCH_ROWS = 500;
/** No password matches this, so the account cannot sign in until an admin sets one. */
const UNUSABLE_PASSWORD_HASH = "!";

const scrypt = promisify<crypto.BinaryLike, crypto.BinaryLike, number, Buffer>(crypto.scrypt);

async function ensureBackupsDir() {
  const dir = storagePath("backups");
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  return dir;
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), sizes.length - 1);
  return `${parseFloat((bytes / 1024 ** i).toFixed(2))} ${sizes[i]}`;
}

function calculateChecksum(data: string): string {
  return crypto.createHash("sha256").update(data, "utf8").digest("hex");
}

/** Newest first. Older archives were always encrypted with the sign-in secrets. */
function serverSecrets(): string[] {
  const fromJwt = `${appEnv.JWT_ACCESS_SECRET}::shoperp-vault-encryption-key::${appEnv.JWT_REFRESH_SECRET}`;
  return appEnv.BACKUP_ENCRYPTION_KEY ? [appEnv.BACKUP_ENCRYPTION_KEY, fromJwt] : [fromJwt];
}

export async function encryptBackupPayload(
  payload: BackupPayload,
  customPassword?: string,
): Promise<EncryptedBackupArchive> {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = await scrypt(customPassword || serverSecrets()[0], salt, 32);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload), "utf8"), cipher.final()]);

  return {
    format: ARCHIVE_FORMAT,
    algorithm: "aes-256-gcm",
    kdf: "scrypt",
    salt: salt.toString("hex"),
    iv: iv.toString("hex"),
    authTag: cipher.getAuthTag().toString("hex"),
    isPasswordProtected: Boolean(customPassword),
    createdAt: payload.metadata.createdAt,
    createdBy: payload.metadata.createdBy?.name,
    version: payload.metadata.version,
    totalRecords: payload.metadata.totalRecords,
    tableStats: payload.metadata.tableStats,
    payload: encrypted.toString("base64"),
  };
}

async function decryptText(archive: Partial<EncryptedBackupArchive>, secret: string) {
  const authTag = Buffer.from(archive.authTag ?? "", "hex");
  if (authTag.length !== 16) {
    return null;
  }

  const key = await scrypt(secret, Buffer.from(archive.salt ?? "", "hex"), 32);

  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(archive.iv ?? "", "hex"));
    decipher.setAuthTag(authTag);
    return Buffer.concat([
      decipher.update(archive.payload ?? "", "base64"),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return null;
  }
}

export async function decryptBackupArchive(
  archiveData: unknown,
  password?: string,
): Promise<BackupPayload> {
  if (!archiveData || typeof archiveData !== "object") {
    throw new ApiError(422, "Invalid backup data format");
  }

  const archive = archiveData as Partial<EncryptedBackupArchive>;
  if (archive.format !== ARCHIVE_FORMAT) {
    return validateBackupPayload(archiveData);
  }

  if (
    [archive.salt, archive.iv, archive.authTag, archive.payload].some(
      (part) => typeof part !== "string" || !part,
    )
  ) {
    throw new ApiError(422, "The backup file is damaged");
  }

  if (archive.isPasswordProtected && !password) {
    throw new ApiError(422, "This backup is protected. Enter the password it was made with");
  }

  for (const secret of archive.isPasswordProtected ? [password as string] : serverSecrets()) {
    const text = await decryptText(archive, secret);
    if (text !== null) {
      return validateBackupPayload(JSON.parse(text));
    }
  }

  throw new ApiError(
    422,
    archive.isPasswordProtected
      ? "The password is wrong or the backup file is damaged"
      : "This backup was made with a different encryption key. Set BACKUP_ENCRYPTION_KEY (or the JWT secrets) to the values used when it was made",
  );
}

export function validateBackupPayload(payload: unknown): BackupPayload {
  const { metadata, tables } = (payload ?? {}) as Partial<BackupPayload>;

  if (!metadata || typeof metadata !== "object" || !tables || typeof tables !== "object") {
    throw new ApiError(422, "This is not a ShopERP backup file");
  }

  if (metadata.platform !== "ShopERP") {
    throw new ApiError(422, "This is not a ShopERP backup file");
  }

  const version = SCHEMA_VERSIONS.indexOf(metadata.schemaVersion);
  if (version < 0) {
    throw new ApiError(422, "This backup was made by a newer version of ShopERP. Update first");
  }

  if (
    metadata.schemaVersion !== LEGACY_SCHEMA_VERSION &&
    metadata.checksum !== calculateChecksum(JSON.stringify(tables))
  ) {
    throw new ApiError(422, "The backup file is damaged or was changed");
  }

  const known = new Set<string>([...BACKUP_TABLES_ORDER, ...EPHEMERAL_TABLES]);
  for (const [name, rows] of Object.entries(tables)) {
    if (!known.has(name)) {
      throw new ApiError(422, `The backup has an unknown table: ${name.slice(0, 60)}`);
    }

    if (!Array.isArray(rows) || rows.some((row) => !row || typeof row !== "object" || Array.isArray(row))) {
      throw new ApiError(422, `The backup has invalid rows in ${name}`);
    }
  }

  const missing = BACKUP_TABLES_ORDER.filter((name) =>
      !tables[name] &&
      version >= SCHEMA_VERSIONS.indexOf(TABLE_ADDED_IN[name] ?? LEGACY_SCHEMA_VERSION),
  );
  if (missing.length) {
    throw new ApiError(422, `The backup is incomplete. Missing: ${missing.join(", ")}`);
  }

  return { metadata, tables };
}

type Creator = Pick<SessionUser, "id" | "email" | "name">;

async function readTables(
  conn: PoolConnection,
  user: Creator | undefined,
  lock: boolean,
): Promise<BackupPayload> {
  const tables: Record<string, Row[]> = {};
  const tableStats: Record<string, number> = {};
  let totalRecords = 0;

  for (const tableName of BACKUP_TABLES_ORDER) {
    // An error stops the backup. A file that silently misses a table is not a backup.
    const [rows] = await conn.query<RowDataPacket[]>(
      `SELECT * FROM \`${tableName}\`${lock ? " FOR UPDATE" : ""}`,
    );
    tables[tableName] = rows;
    tableStats[tableName] = rows.length;
    totalRecords += rows.length;
  }

  return {
    metadata: {
      platform: "ShopERP",
      version: APP_VERSION,
      schemaVersion: SCHEMA_VERSION,
      createdAt: new Date().toISOString(),
      createdBy: user ? { id: user.id, email: user.email, name: user.name } : undefined,
      tableStats,
      totalRecords,
      checksum: calculateChecksum(JSON.stringify(tables)),
    },
    tables,
  };
}

/** Reads every table as it was at one moment, while the shop keeps selling. */
export async function generateBackupPayload(user?: Creator): Promise<BackupPayload> {
  const conn = await getPool().getConnection();

  try {
    await conn.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
    await conn.query("START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY");
    const payload = await readTables(conn, user, false);
    await conn.commit();
    return payload;
  } catch (error) {
    await conn.rollback().catch(() => undefined);
    throw error;
  } finally {
    conn.release();
  }
}

/** For people who want to read their data in another tool. It holds no password hashes. */
export function withoutSecrets(payload: BackupPayload): BackupPayload {
  const users = payload.tables.users.map(({ password_hash: _hash, ...user }) => user);
  const tables = { ...payload.tables, users };

  return {
    metadata: { ...payload.metadata, checksum: calculateChecksum(JSON.stringify(tables)) },
    tables,
  };
}

function backupFilename(prefix: string) {
  const time = new Date().toISOString().replace(/[:.]/g, "-").replace("T", "_").slice(0, 19);
  return `${prefix}_${time}_${crypto.randomBytes(3).toString("hex")}.shoperp`;
}

async function writeSnapshot(
  payload: BackupPayload,
  prefix: string,
  customPassword?: string,
): Promise<SnapshotSummary> {
  const dir = await ensureBackupsDir();
  const archive = await encryptBackupPayload(payload, customPassword);
  const filename = backupFilename(prefix);
  const filePath = path.join(dir, filename);

  // Written under another name first, so a crash cannot leave half a backup in the list.
  const partialPath = `${filePath}.partial`;
  try {
    const handle = await fs.open(partialPath, "wx", 0o600);
    try {
      await handle.writeFile(JSON.stringify(archive), "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
    await fs.rename(partialPath, filePath);
  } catch (error) {
    await fs.rm(partialPath, { force: true });
    throw error;
  }

  return summarize(filename, (await fs.stat(filePath)).size, archive);
}

function summarize(
  filename: string,
  size: number,
  header: Partial<Omit<EncryptedBackupArchive, "payload">>,
): SnapshotSummary {
  return {
    filename,
    fileSizeBytes: size,
    formattedSize: formatBytes(size),
    createdAt: header.createdAt ?? new Date(0).toISOString(),
    createdBy: header.createdBy ?? "System",
    version: header.version ?? "v1.0.0",
    totalRecords: header.totalRecords ?? 0,
    tableStats: header.tableStats ?? {},
    isSafetySnapshot: filename.startsWith(SAFETY_PREFIX),
    isEncrypted: header.format === ARCHIVE_FORMAT,
    isPasswordProtected: Boolean(header.isPasswordProtected),
  };
}

export async function createServerSnapshot(
  user?: Creator,
  customName?: string,
): Promise<SnapshotSummary> {
  const label = (customName ?? "").trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "_").slice(0, 30);
  const prefix = label && !label.startsWith(SAFETY_PREFIX) ? label : "shoperp_backup";
  return writeSnapshot(await generateBackupPayload(user), prefix);
}

/** The archive's details without reading its data, which can be very large. */
async function readHeader(filePath: string): Promise<Partial<EncryptedBackupArchive>> {
  const handle = await fs.open(filePath, "r");
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(16 * 1024), 0, 16 * 1024, 0);
    const head = buffer.toString("utf8", 0, bytesRead).match(/^([\s\S]*?),\s*"payload"\s*:/);
    if (head) {
      return JSON.parse(`${head[1]}}`);
    }
  } finally {
    await handle.close();
  }

  const plain = JSON.parse(await fs.readFile(filePath, "utf8")) as Partial<BackupPayload>;
  return { ...plain.metadata, createdBy: plain.metadata?.createdBy?.name };
}

export async function listServerSnapshots(): Promise<SnapshotSummary[]> {
  const dir = await ensureBackupsDir();
  const snapshots: SnapshotSummary[] = [];

  for (const filename of await fs.readdir(dir)) {
    if (!SNAPSHOT_NAME.test(filename)) continue;

    const filePath = path.join(dir, filename);
    try {
      const stat = await fs.stat(filePath);
      snapshots.push(summarize(filename, stat.size, await readHeader(filePath)));
    } catch (error) {
      console.error(`Backup file ${filename} cannot be read`, error);
    }
  }

  return snapshots.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

async function snapshotPath(filename: string) {
  if (!SNAPSHOT_NAME.test(filename)) {
    throw new ApiError(404, "Backup file not found");
  }

  return path.join(await ensureBackupsDir(), filename);
}

export async function readServerSnapshot(filename: string): Promise<string> {
  try {
    return await fs.readFile(await snapshotPath(filename), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new ApiError(404, "Backup file not found");
    }

    throw error;
  }
}

export async function deleteServerSnapshot(filename: string): Promise<void> {
  try {
    await fs.unlink(await snapshotPath(filename));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new ApiError(404, "Backup file not found");
    }

    throw error;
  }
}

/** Deletes the oldest files that were saved with exactly this label. */
export async function pruneSnapshots(label: string, keep: number): Promise<string[]> {
  const exactLabel = new RegExp(`^${label}_\\d{4}-\\d{2}-\\d{2}_`);
  const old = (await listServerSnapshots())
    .filter((snapshot) => exactLabel.test(snapshot.filename))
    .slice(keep);

  for (const snapshot of old) {
    await deleteServerSnapshot(snapshot.filename);
  }

  return old.map((snapshot) => snapshot.filename);
}

interface ColumnRow extends RowDataPacket {
  table_name: string;
  column_name: string;
  data_type: string;
}

async function loadColumnTypes(conn: PoolConnection) {
  const [rows] = await conn.query<ColumnRow[]>(
    `SELECT TABLE_NAME AS table_name, COLUMN_NAME AS column_name, DATA_TYPE AS data_type
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()`,
  );

  const types = new Map<string, Map<string, string>>();
  for (const row of rows) {
    const columns = types.get(row.table_name) ?? new Map<string, string>();
    columns.set(row.column_name, row.data_type.toLowerCase());
    types.set(row.table_name, columns);
  }

  return types;
}

function toSqlValue(value: unknown, type: string): string | number | null {
  if (value === null || value === undefined) return null;
  if (type === "json") return JSON.stringify(value);
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "number") return value;
  if (typeof value !== "string") {
    throw new ApiError(422, "The backup has a value that cannot be stored");
  }

  if (type === "date") return value.slice(0, 10);
  if (type === "datetime" || type === "timestamp") {
    return value.replace("T", " ").replace(/(\.\d+)?Z?$/, "");
  }

  return value;
}

/** Column names go into the SQL text, so only names this database has are accepted. */
function assertKnownColumns(payload: BackupPayload, types: Map<string, Map<string, string>>) {
  for (const table of BACKUP_TABLES_ORDER) {
    const known = types.get(table);
    for (const row of payload.tables[table] ?? []) {
      const unknown = Object.keys(row).find((column) => !known?.has(column));
      if (unknown) {
        throw new ApiError(422, `The backup has an unknown column in ${table}: ${unknown.slice(0, 60)}`);
      }
    }
  }
}

async function insertRows(
  conn: PoolConnection,
  table: string,
  rows: Row[],
  types: Map<string, string>,
) {
  if (!rows.length) return;

  // A column that some rows leave out gets its default from the database.
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const key = Object.keys(row).sort().join(",");
    const group = groups.get(key);
    if (group) {
      group.push(row);
    } else {
      groups.set(key, [row]);
    }
  }

  for (const group of groups.values()) {
    const columns = Object.keys(group[0]).sort();
    const names = columns.map((column) => `\`${column}\``).join(", ");
    for (let start = 0; start < group.length; start += INSERT_BATCH_ROWS) {
      const values = group
        .slice(start, start + INSERT_BATCH_ROWS)
        .map((row) => columns.map((column) => toSqlValue(row[column], types.get(column) ?? "")));
      await conn.query(`INSERT INTO \`${table}\` (${names}) VALUES ?`, [values]);
    }
  }
}

/** A plain export has no password hashes. Accounts that still exist keep their password. */
function keepPasswords(users: Row[], currentUsers: Row[]) {
  const current = new Map(currentUsers.map((user) => [user.id, user.password_hash]));
  const restored = users.map((user) => ({
    ...user,
    password_hash: user.password_hash ?? current.get(user.id) ?? UNUSABLE_PASSWORD_HASH,
  })) as Row[];

  const canSignIn = restored.some(
    (user) =>
      user.role === "admin" &&
      Number(user.is_active) === 1 &&
      user.password_hash !== UNUSABLE_PASSWORD_HASH,
  );
  if (!canSignIn) {
    throw new ApiError(422, "The backup has no admin who could sign in, so it was not restored");
  }

  return restored;
}

/**
 * Replaces all data with the backup, or changes nothing when any step fails.
 * The current data is saved to a snapshot first. Everyone is signed out afterwards.
 */
export async function restoreDatabase(
  archive: unknown,
  user: SessionUser,
  password?: string,
  request?: NextRequest,
): Promise<{ restoredTables: number; totalRecordsRestored: number; safetySnapshot: string }> {
  const backup = await decryptBackupArchive(archive, password);

  return withTransaction(async (conn) => {
    const types = await loadColumnTypes(conn);
    assertKnownColumns(backup, types);

    // The rows stay locked until the restore ends, so no sale can fall in between.
    const current = await readTables(conn, user, true);
    const users = keepPasswords(backup.tables.users, current.tables.users);
    const safety = await writeSnapshot(current, SAFETY_PREFIX);

    for (const table of EPHEMERAL_TABLES) {
      await conn.query(`DELETE FROM \`${table}\``);
    }
    for (const table of [...BACKUP_TABLES_ORDER].reverse()) {
      await conn.query(`DELETE FROM \`${table}\``);
    }

    let totalRecords = 0;
    for (const table of BACKUP_TABLES_ORDER) {
      const rows = table === "users" ? users : (backup.tables[table] ?? []);
      await insertRows(conn, table, rows, types.get(table) ?? new Map());
      totalRecords += rows.length;
    }

    if (backup.metadata.schemaVersion === LEGACY_SCHEMA_VERSION) {
      for (const statement of legacyTimesToUtcStatements) {
        await conn.query(statement);
      }
    }
    for (const statement of [...ledgerBackfillStatements, ...branchBackfillStatements]) {
      await conn.query(statement);
    }

    await conn.query("UPDATE login_history SET logged_out_at = NOW() WHERE logged_out_at IS NULL");

    const actorExists = users.some((row) => row.id === user.id);
    await logAudit(
      {
        action: "Database Restored",
        tableName: "all_tables",
        recordId: backup.metadata.createdAt,
        detail: `Database restored from the backup of ${backup.metadata.createdAt} (${totalRecords} records). Previous data: ${safety.filename}`,
        userId: actorExists ? user.id : null,
        userEmail: user.email,
      },
      request,
      conn,
    );

    return {
      restoredTables: BACKUP_TABLES_ORDER.length,
      totalRecordsRestored: totalRecords,
      safetySnapshot: safety.filename,
    };
  });
}

export function backupDownload(content: string, filename: string) {
  return new Response(content, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}

export function exportFilename(plain: boolean) {
  return plain
    ? backupFilename("shoperp_data").replace(/\.shoperp$/, ".json")
    : backupFilename("shoperp_encrypted_backup");
}

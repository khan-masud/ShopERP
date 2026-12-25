import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import type { NextRequest } from "next/server";
import { logAudit } from "@/lib/server/audit";
import { dbQuery, withTransaction, type DbRow } from "@/lib/server/db";
import { appEnv } from "@/lib/server/env";
import { ApiError } from "@/lib/server/errors";
import type { SessionUser } from "@/lib/server/require-user";
import { APP_VERSION } from "@/lib/version";

export interface TableBackupData {
  tableName: string;
  count: number;
  rows: Record<string, unknown>[];
}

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
  tables: Record<string, Record<string, unknown>[]>;
}

export interface EncryptedBackupArchive {
  format: "SHOPERP_ENCRYPTED_ARCHIVE_V1";
  algorithm: "aes-256-gcm";
  kdf: "scrypt";
  salt: string; // hex
  iv: string; // hex
  authTag: string; // hex
  checksum: string; // sha-256
  isPasswordProtected: boolean;
  createdAt: string;
  version: string;
  totalRecords: number;
  tableStats: Record<string, number>;
  payload: string; // base64 ciphertext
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

export const BACKUP_TABLES_ORDER = [
  "site_settings",
  "role_permissions",
  "users",
  "login_history",
  "products",
  "customers",
  "sales",
  "sale_items",
  "stock_history",
  "expenses",
  "due_payments",
  "sale_refunds",
  "sale_refund_items",
  "audit_logs",
  "user_refresh_tokens",
  "auth_login_attempts",
  "idempotency_keys",
] as const;

function getBackupsDir() {
  return path.join(process.cwd(), "storage", "backups");
}

async function ensureBackupsDir() {
  const dir = getBackupsDir();
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}

function calculateChecksum(data: string): string {
  return crypto.createHash("sha256").update(data, "utf8").digest("hex");
}

function getSystemMasterSecret(): string {
  return `${appEnv.JWT_ACCESS_SECRET}::shoperp-vault-encryption-key::${appEnv.JWT_REFRESH_SECRET}`;
}

export function encryptBackupPayload(
  payload: BackupPayload,
  customPassword?: string,
): EncryptedBackupArchive {
  const plainText = JSON.stringify(payload);
  const checksum = calculateChecksum(plainText);

  const isPasswordProtected = Boolean(customPassword && customPassword.trim().length > 0);
  const secretKey = isPasswordProtected ? (customPassword as string) : getSystemMasterSecret();

  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(16);
  const key = crypto.scryptSync(secretKey, salt, 32);

  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  let encrypted = cipher.update(plainText, "utf8", "base64");
  encrypted += cipher.final("base64");
  const authTag = cipher.getAuthTag();

  return {
    format: "SHOPERP_ENCRYPTED_ARCHIVE_V1",
    algorithm: "aes-256-gcm",
    kdf: "scrypt",
    salt: salt.toString("hex"),
    iv: iv.toString("hex"),
    authTag: authTag.toString("hex"),
    checksum,
    isPasswordProtected,
    createdAt: payload.metadata.createdAt,
    version: payload.metadata.version,
    totalRecords: payload.metadata.totalRecords,
    tableStats: payload.metadata.tableStats,
    payload: encrypted,
  };
}

export function decryptBackupArchive(
  archiveData: unknown,
  password?: string,
): BackupPayload {
  if (!archiveData || typeof archiveData !== "object") {
    throw new ApiError(422, "Invalid backup data format");
  }

  const maybeEncrypted = archiveData as Partial<EncryptedBackupArchive>;

  // Check if this is an encrypted archive
  if (maybeEncrypted.format === "SHOPERP_ENCRYPTED_ARCHIVE_V1") {
    const {
      salt,
      iv,
      authTag,
      payload,
      isPasswordProtected,
      checksum,
    } = maybeEncrypted;

    if (!salt || !iv || !authTag || !payload) {
      throw new ApiError(422, "Corrupted encrypted backup archive header");
    }

    if (isPasswordProtected && (!password || !password.trim())) {
      throw new ApiError(401, "This backup is password-protected. Please provide the decryption password.");
    }

    const secretKey = isPasswordProtected ? (password as string) : getSystemMasterSecret();

    try {
      const saltBuf = Buffer.from(salt, "hex");
      const ivBuf = Buffer.from(iv, "hex");
      const authTagBuf = Buffer.from(authTag, "hex");

      const key = crypto.scryptSync(secretKey, saltBuf, 32);
      const decipher = crypto.createDecipheriv("aes-256-gcm", key, ivBuf);
      decipher.setAuthTag(authTagBuf);

      let decrypted = decipher.update(payload, "base64", "utf8");
      decrypted += decipher.final("utf8");

      if (checksum) {
        const computedChecksum = calculateChecksum(decrypted);
        if (computedChecksum !== checksum) {
          throw new ApiError(422, "Checksum mismatch: Backup archive data may have been tampered with");
        }
      }

      const parsed = JSON.parse(decrypted) as BackupPayload;
      return validateBackupPayload(parsed);
    } catch (err: unknown) {
      if (err instanceof ApiError) throw err;
      throw new ApiError(
        400,
        isPasswordProtected
          ? "Invalid decryption password or corrupted archive"
          : "Failed to decrypt archive with system master key",
      );
    }
  }

  // Fallback: It is an unencrypted standard BackupPayload
  return validateBackupPayload(archiveData);
}

export async function generateBackupPayload(user?: SessionUser): Promise<BackupPayload> {
  const tables: Record<string, Record<string, unknown>[]> = {};
  const tableStats: Record<string, number> = {};
  let totalRecords = 0;

  for (const tableName of BACKUP_TABLES_ORDER) {
    try {
      const rows = await dbQuery<DbRow[]>(`SELECT * FROM \`${tableName}\``);
      tables[tableName] = rows;
      tableStats[tableName] = rows.length;
      totalRecords += rows.length;
    } catch {
      tables[tableName] = [];
      tableStats[tableName] = 0;
    }
  }

  const rawTablesString = JSON.stringify(tables);
  const checksum = calculateChecksum(rawTablesString);

  const metadata: BackupMetadata = {
    platform: "ShopERP",
    version: APP_VERSION,
    schemaVersion: "1.0.0",
    createdAt: new Date().toISOString(),
    createdBy: user
      ? {
          id: user.id,
          email: user.email,
          name: user.name,
        }
      : undefined,
    tableStats,
    totalRecords,
    checksum,
  };

  return {
    metadata,
    tables,
  };
}

export async function createServerSnapshot(
  user?: SessionUser,
  customName?: string,
  isSafety = false,
  customPassword?: string,
): Promise<SnapshotSummary> {
  const dir = await ensureBackupsDir();
  const rawPayload = await generateBackupPayload(user);
  const encryptedArchive = encryptBackupPayload(rawPayload, customPassword);

  const timestamp = new Date()
    .toISOString()
    .replace(/[:.]/g, "-")
    .replace("T", "_")
    .slice(0, 19);

  const sanitizedPrefix = customName
    ? customName.toLowerCase().replace(/[^a-z0-9_-]/g, "_").slice(0, 30)
    : "shoperp_backup";

  const filename = `${sanitizedPrefix}_${timestamp}.shoperp`;
  const filePath = path.join(dir, filename);

  const jsonContent = JSON.stringify(encryptedArchive, null, 2);
  await fs.writeFile(filePath, jsonContent, "utf8");

  const stat = await fs.stat(filePath);

  return {
    filename,
    fileSizeBytes: stat.size,
    formattedSize: formatBytes(stat.size),
    createdAt: rawPayload.metadata.createdAt,
    createdBy: user?.name ?? "System",
    version: rawPayload.metadata.version,
    totalRecords: rawPayload.metadata.totalRecords,
    tableStats: rawPayload.metadata.tableStats,
    isSafetySnapshot: isSafety,
    isEncrypted: true,
    isPasswordProtected: Boolean(customPassword),
  };
}

export async function listServerSnapshots(): Promise<SnapshotSummary[]> {
  const dir = await ensureBackupsDir();
  const files = await fs.readdir(dir);
  const snapshots: SnapshotSummary[] = [];

  for (const file of files) {
    if (!file.endsWith(".shoperp") && !file.endsWith(".json")) continue;
    try {
      const filePath = path.join(dir, file);
      const stat = await fs.stat(filePath);
      const content = await fs.readFile(filePath, "utf8");
      const parsed = JSON.parse(content);

      if (parsed.format === "SHOPERP_ENCRYPTED_ARCHIVE_V1") {
        snapshots.push({
          filename: file,
          fileSizeBytes: stat.size,
          formattedSize: formatBytes(stat.size),
          createdAt: parsed.createdAt ?? stat.mtime.toISOString(),
          createdBy: "System",
          version: parsed.version ?? "v1.0.0",
          totalRecords: parsed.totalRecords ?? 0,
          tableStats: parsed.tableStats ?? {},
          isSafetySnapshot: file.startsWith("safety_pre_restore"),
          isEncrypted: true,
          isPasswordProtected: Boolean(parsed.isPasswordProtected),
        });
      } else {
        // Plain json backup compatibility
        const plain = parsed as BackupPayload;
        snapshots.push({
          filename: file,
          fileSizeBytes: stat.size,
          formattedSize: formatBytes(stat.size),
          createdAt: plain.metadata?.createdAt ?? stat.mtime.toISOString(),
          createdBy: plain.metadata?.createdBy?.name ?? "System",
          version: plain.metadata?.version ?? "v1.0.0",
          totalRecords: plain.metadata?.totalRecords ?? 0,
          tableStats: plain.metadata?.tableStats ?? {},
          isSafetySnapshot: file.startsWith("safety_pre_restore"),
          isEncrypted: false,
          isPasswordProtected: false,
        });
      }
    } catch {
      // Ignore corrupted files
    }
  }

  // Sort latest first
  return snapshots.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

export async function getServerSnapshotFile(filename: string): Promise<unknown> {
  const sanitized = path.basename(filename);
  const dir = await ensureBackupsDir();
  const filePath = path.join(dir, sanitized);

  try {
    const content = await fs.readFile(filePath, "utf8");
    return JSON.parse(content);
  } catch {
    throw new ApiError(404, "Backup snapshot file not found");
  }
}

export async function deleteServerSnapshot(filename: string): Promise<void> {
  const sanitized = path.basename(filename);
  const dir = await ensureBackupsDir();
  const filePath = path.join(dir, sanitized);

  try {
    await fs.unlink(filePath);
  } catch {
    throw new ApiError(404, "Snapshot file not found or already deleted");
  }
}

export function validateBackupPayload(payload: unknown): BackupPayload {
  if (!payload || typeof payload !== "object") {
    throw new ApiError(422, "Invalid backup payload format");
  }

  const p = payload as Partial<BackupPayload>;

  if (!p.metadata || !p.tables || typeof p.tables !== "object") {
    throw new ApiError(422, "Corrupted backup archive: missing metadata or tables object");
  }

  if (p.metadata.platform && p.metadata.platform !== "ShopERP") {
    throw new ApiError(422, `Incompatible backup format from platform '${p.metadata.platform}'`);
  }

  return p as BackupPayload;
}

const ISO_DATETIME_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?$/i;

function formatValueForSql(val: unknown): string | number | null {
  if (val === undefined || val === null) return null;
  if (typeof val === "boolean") return val ? 1 : 0;
  if (typeof val === "string") {
    if (ISO_DATETIME_REGEX.test(val)) {
      const d = new Date(val);
      if (!isNaN(d.getTime())) {
        const year = d.getUTCFullYear();
        const month = String(d.getUTCMonth() + 1).padStart(2, "0");
        const day = String(d.getUTCDate()).padStart(2, "0");
        const hours = String(d.getUTCHours()).padStart(2, "0");
        const minutes = String(d.getUTCMinutes()).padStart(2, "0");
        const seconds = String(d.getUTCSeconds()).padStart(2, "0");
        return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
      }
    }
    return val;
  }
  if (typeof val === "number") return val;
  // Backup payloads are parsed JSON, so anything left is an object or array.
  return JSON.stringify(val);
}

export async function restoreDatabase(
  rawOrEncryptedArchive: unknown,
  user: SessionUser,
  password?: string,
  request?: NextRequest,
): Promise<{ restoredTables: number; totalRecordsRestored: number; safetySnapshot: string }> {
  // Decrypt and validate payload
  const validated = decryptBackupArchive(rawOrEncryptedArchive, password);

  // 1. Create an automatic safety snapshot of current state before touching anything
  const safety = await createServerSnapshot(user, "shoperp_backup", true);

  // 2. Perform restoration in a single transaction
  let restoredRecordsCount = 0;
  let restoredTablesCount = 0;

  await withTransaction(async (conn) => {
    // Disable foreign key checks to safely truncate and batch insert
    await conn.execute("SET FOREIGN_KEY_CHECKS = 0;");

    try {
      for (const tableName of BACKUP_TABLES_ORDER) {
        const rows = validated.tables[tableName];
        if (!rows || !Array.isArray(rows)) continue;

        // Truncate current table
        await conn.execute(`TRUNCATE TABLE \`${tableName}\`;`);

        if (rows.length > 0) {
          // Batch insert rows
          const columns = Object.keys(rows[0]);
          const escapedColumns = columns.map((col) => `\`${col}\``).join(", ");
          const placeholders = columns.map(() => "?").join(", ");
          const sql = `INSERT INTO \`${tableName}\` (${escapedColumns}) VALUES (${placeholders})`;

          for (const row of rows) {
            const values = columns.map((col) => formatValueForSql(row[col]));
            await conn.execute(sql, values);
          }

          restoredRecordsCount += rows.length;
        }

        restoredTablesCount += 1;
      }
    } finally {
      // Always re-enable foreign keys
      await conn.execute("SET FOREIGN_KEY_CHECKS = 1;");
    }

    // 3. Log audit event
    await logAudit(
      {
        action: "Database Restored",
        tableName: "all_tables",
        recordId: validated.metadata.createdAt,
        detail: `Full database restored from snapshot (${restoredRecordsCount} records, ${restoredTablesCount} tables). Safety snapshot: ${safety.filename}`,
        userId: user.id,
        userEmail: user.email,
      },
      request,
      conn,
    );
  });

  return {
    restoredTables: restoredTablesCount,
    totalRecordsRestored: restoredRecordsCount,
    safetySnapshot: safety.filename,
  };
}

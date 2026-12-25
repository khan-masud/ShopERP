import mysql, {
  type Pool,
  type PoolConnection,
  type QueryResult,
  type ResultSetHeader,
  type RowDataPacket,
} from "mysql2/promise";
import { buildDbConfig } from "@/lib/server/db-config";
import { appEnv } from "@/lib/server/env";
import { isDbConnectionCapacityError, isDbRetryableTransactionError } from "@/lib/server/errors";

type DbParam = string | number | boolean | Date | null;
type GlobalWithDbPool = typeof globalThis & {
  __shoperpDbPool?: Pool;
};

const globalWithDbPool = globalThis as GlobalWithDbPool;

function wait(ms: number) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function runWithCapacityRetry<T>(operation: () => Promise<T>) {
  const attempts = appEnv.DB_RETRY_MAX_ATTEMPTS;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      const lastAttempt = attempt === attempts;
      if (!isDbConnectionCapacityError(error) || lastAttempt) {
        throw error;
      }

      const backoff = appEnv.DB_RETRY_BASE_DELAY_MS * 2 ** (attempt - 1);
      await wait(backoff);
    }
  }

  throw new Error("Unreachable retry state");
}

/**
 * MySQL sends decimals as text. Money stays that way, but a quantity is a plain number
 * everywhere in the app, so every column with one of these names becomes a number.
 */
const QUANTITY_COLUMNS = new Set([
  "stock",
  "total_stock",
  "min_stock",
  "low_stock_threshold",
  "quantity",
  "original_quantity",
  "received_quantity",
  "returned_quantity",
  "total_quantity",
  "quantity_change",
  "quantity_before",
  "quantity_after",
]);

function createPool() {
  const pool = mysql.createPool({
    ...buildDbConfig(appEnv),
    waitForConnections: true,
    connectionLimit: appEnv.DB_POOL_LIMIT,
    maxIdle: appEnv.DB_POOL_LIMIT,
    idleTimeout: 60_000,
    queueLimit: appEnv.DB_POOL_QUEUE_LIMIT,
    connectTimeout: appEnv.DB_CONNECT_TIMEOUT_MS,
    enableKeepAlive: true,
    keepAliveInitialDelay: 0,
    typeCast(field, next) {
      if (field.type !== "NEWDECIMAL" || !QUANTITY_COLUMNS.has(field.name)) {
        return next();
      }

      const text = field.string();
      return text === null ? null : Number(text);
    },
  });

  // Every connection stores and reads instants in UTC, whatever the server's own
  // time zone is. Queries on a connection run in order, so this always runs first.
  pool.pool.on("connection", (connection) => {
    connection.query("SET time_zone = '+00:00', SESSION group_concat_max_len = 1048576");
  });

  return pool;
}

export function getPool() {
  if (!globalWithDbPool.__shoperpDbPool) {
    globalWithDbPool.__shoperpDbPool = createPool();
  }

  return globalWithDbPool.__shoperpDbPool;
}

export async function dbQuery<T extends RowDataPacket[] = RowDataPacket[]>(
  sql: string,
  params: DbParam[] = [],
  conn?: PoolConnection,
) {
  if (conn) {
    const [rows] = await conn.query<T>(sql, params);
    return rows;
  }

  const [rows] = await runWithCapacityRetry(() => getPool().query<T>(sql, params));
  return rows;
}

export async function dbExecute(
  sql: string,
  params: DbParam[] = [],
  conn?: PoolConnection,
) {
  if (conn) {
    const [result] = await conn.execute<ResultSetHeader>(sql, params);
    return result;
  }

  const [result] = await runWithCapacityRetry(() =>
    getPool().execute<ResultSetHeader>(sql, params),
  );
  return result;
}

const TRANSACTION_MAX_ATTEMPTS = 5;

/**
 * Runs the callback in a transaction. The callback runs again from the start when
 * MySQL picks the transaction as a deadlock victim, so keep side effects other
 * than SQL out of it.
 */
export async function withTransaction<T>(
  callback: (conn: PoolConnection) => Promise<T>,
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await runTransaction(callback);
    } catch (error) {
      if (!isDbRetryableTransactionError(error) || attempt >= TRANSACTION_MAX_ATTEMPTS) {
        throw error;
      }

      await wait(Math.random() * 40 * 2 ** attempt);
    }
  }
}

async function runTransaction<T>(
  callback: (conn: PoolConnection) => Promise<T>,
): Promise<T> {
  const conn = await runWithCapacityRetry(() => getPool().getConnection());

  try {
    await conn.beginTransaction();
    const result = await callback(conn);
    await conn.commit();
    return result;
  } catch (error) {
    try {
      await conn.rollback();
    } catch {
      // Ignore rollback failures and preserve the original transactional error.
    }
    throw error;
  } finally {
    conn.release();
  }
}

export type DbRow = RowDataPacket;
export type DbWriteResult = QueryResult;

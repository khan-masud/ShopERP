import fs from "fs/promises";
import path from "path";
import type { Connection, RowDataPacket } from "mysql2/promise";
import {
  branchBackfillStatements,
  ledgerBackfillStatements,
  legacyTimesToUtcStatements,
} from "@/lib/server/schema/backfill";

interface MigrationRow extends RowDataPacket {
  name: string;
  completed_steps: number;
  completed_at: Date | null;
}

type Migration = {
  name: string;
  /** Statements run one by one, and progress is saved after each of them. */
  steps?: string[];
  /** Safe to run again from the start after a failure. */
  script?: string;
  /** Data changes that must all happen or not at all. */
  transaction?: string[];
};

const LOCK_NAME = "shoperp_schema_migration";

async function loadMigrations(root: string): Promise<Migration[]> {
  const read = (file: string) =>
    fs.readFile(path.join(root, "database", "migrations", file), "utf8");
  const split = (sql: string) =>
    sql
      .replace(/^--.*$/gm, "")
      .split(/;\s*$/m)
      .map((statement) => statement.trim())
      .filter(Boolean);

  return [
    { name: "001_init", script: await read("001_init.sql") },
    { name: "002_utc_times", transaction: legacyTimesToUtcStatements },
    { name: "003_sales_ledger", steps: split(await read("003_sales_ledger.sql")) },
    {
      name: "004_branches_suppliers_shifts",
      steps: split(await read("004_branches_suppliers_shifts.sql")),
    },
  ];
}

/** Brings any earlier database up to date. The connection must allow multiple statements. */
export async function migrateDatabase(
  conn: Connection,
  log: (message: string) => void = () => undefined,
  root = process.cwd(),
) {
  const [lockRows] = await conn.query<RowDataPacket[]>("SELECT GET_LOCK(?, 30) AS locked", [LOCK_NAME]);
  if (lockRows[0]?.locked !== 1) {
    throw new Error("Another migration is running on this database. Try again when it has finished.");
  }

  try {
    await conn.query("SET time_zone = '+00:00'");
    await conn.query(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
        name VARCHAR(120) PRIMARY KEY,
        completed_steps INT NOT NULL DEFAULT 0,
        completed_at DATETIME NULL
      ) ENGINE=InnoDB`,
    );

    const [rows] = await conn.query<MigrationRow[]>("SELECT * FROM schema_migrations");
    const progress = new Map(rows.map((row) => [row.name, row]));

    for (const migration of await loadMigrations(root)) {
      if (progress.get(migration.name)?.completed_at) {
        continue;
      }

      const saveProgress = (steps: number, done: boolean) =>
        conn.query(
          `INSERT INTO schema_migrations (name, completed_steps, completed_at)
           VALUES (?, ?, IF(?, NOW(), NULL))
           ON DUPLICATE KEY UPDATE completed_steps = VALUES(completed_steps), completed_at = VALUES(completed_at)`,
          [migration.name, steps, done],
        );

      if (migration.script) {
        await conn.query(migration.script);
      }

      const steps = migration.steps ?? [];
      const firstStep = progress.get(migration.name)?.completed_steps ?? 0;
      for (let index = firstStep; index < steps.length; index += 1) {
        await conn.query(steps[index]);
        await saveProgress(index + 1, false);
      }

      if (migration.transaction) {
        await runInTransaction(conn, async () => {
          for (const statement of migration.transaction ?? []) {
            await conn.query(statement);
          }
          await saveProgress(0, true);
        });
      } else {
        await saveProgress(steps.length, true);
      }

      log(`Applied ${migration.name}`);
    }

    await runInTransaction(conn, async () => {
      for (const statement of [...ledgerBackfillStatements, ...branchBackfillStatements]) {
        await conn.query(statement);
      }
    });
  } finally {
    await conn.query("SELECT RELEASE_LOCK(?)", [LOCK_NAME]);
  }
}

async function runInTransaction(conn: Connection, callback: () => Promise<void>) {
  await conn.beginTransaction();
  try {
    await callback();
    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  }
}

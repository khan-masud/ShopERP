import "../../scripts/load-env";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { connect } from "../../scripts/db-connection";
import { dropAllTables } from "./database";

/**
 * Starts the built app on an empty database and runs the integration tests against it.
 * It deletes every table first, so it only accepts a database whose name ends in "_test".
 */
const databaseName = process.env.TEST_DB_NAME ?? "shoperp_test";
if (!databaseName.endsWith("_test")) {
  throw new Error('TEST_DB_NAME must end in "_test", because the tests delete everything in it.');
}

const storage = mkdtempSync(path.join(tmpdir(), "shoperp-test-"));
delete process.env.DATABASE_URL;
Object.assign(process.env, {
  NODE_ENV: "production",
  DB_NAME: databaseName,
  STORAGE_DIR: storage,
  JWT_ACCESS_SECRET: "integration-access-secret-0123456789abcdef",
  JWT_REFRESH_SECRET: "integration-refresh-secret-0123456789abcdef",
  BACKUP_ENCRYPTION_KEY: "integration-backup-key-0123456789abcdef",
  SEED_ADMIN_EMAIL: "admin@example.com",
  SEED_ADMIN_PASSWORD: "Integration1234",
  APP_URL: "https://shop.example.com",
  ALLOWED_ORIGINS: "",
});

const binary = (name: string) => path.resolve("node_modules/.bin", name);

function freePort() {
  return new Promise<number>((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close(() => resolve(typeof address === "object" && address ? address.port : 0));
    });
  });
}

function runScript(file: string) {
  const result = spawnSync(binary("tsx"), [file], { stdio: "inherit" });
  if (result.status !== 0) throw new Error(`${file} failed`);
}

async function emptyDatabase() {
  const connection = await connect({ multipleStatements: true });
  await dropAllTables(connection);
  await connection.end();
}

async function waitUntilReady(url: string) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const response = await fetch(`${url}/api/health`).catch(() => null);
    if (response?.ok) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("The app did not start.");
}

async function run() {
  await emptyDatabase();
  runScript("scripts/apply-schema.ts");
  runScript("scripts/seed-admin.ts");

  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(port)], {
    stdio: ["ignore", "ignore", "inherit"],
  });

  try {
    await waitUntilReady(url);
    const files = ["sales", "shop", "accounts", "backup", "migration"].map((name) => `tests/integration/${name}.test.ts`);
    const result = spawnSync(binary("tsx"), ["--test", "--test-concurrency=1", "--test-reporter=spec", ...files], {
      stdio: "inherit",
      env: { ...process.env, TEST_BASE_URL: url },
    });
    process.exitCode = result.status ?? 1;
  } finally {
    app.kill();
    rmSync(storage, { recursive: true, force: true });
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

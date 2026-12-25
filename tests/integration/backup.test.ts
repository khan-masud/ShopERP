import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { ApiSession } from "../support/api";
import { EXPECTED_LEGACY_LEDGER, legacyTables } from "./legacy-data";
import { addProduct, adminSession, brokenLedgerRules, query } from "./support";

let admin: ApiSession;

before(async () => {
  admin = await adminSession();
  const product = await addProduct(admin, { name: "চিনিগুঁড়া চাল" });
  await admin.ok("POST", "/api/sales/checkout", { items: [{ product_id: product.id, quantity: 1 }], paid: 100 });
});

const counts = async () =>
  (await query(`SELECT (SELECT COUNT(*) FROM sales) AS sales, (SELECT COUNT(*) FROM products) AS products,
                (SELECT SUM(amount) FROM payment_entries) AS money, (SELECT GROUP_CONCAT(name ORDER BY id) FROM products) AS names`))[0];

const download = async (body: Record<string, unknown>) =>
  JSON.parse((await admin.send("POST", "/api/backup/export", body)).text);

async function restore(body: Record<string, unknown>) {
  const result = await admin.send("POST", "/api/backup/restore", body);
  if (result.status === 200) admin = await adminSession();
  return result;
}

test("a backup brings everything back", async () => {
  const saved = await counts();
  const archive = await download({ password: "backup-password" });
  await addProduct(admin);

  assert.equal((await restore({ payload: archive, password: "wrong-password" })).status, 422);
  const result = await restore({ payload: archive, password: "backup-password" });
  assert.equal(result.status, 200);
  assert.deepEqual(await counts(), saved);
  assert.deepEqual(await brokenLedgerRules(), []);
});

test("a readable export has no password hashes and can still be restored", async () => {
  const saved = await counts();
  const payload = await download({ raw: true });
  assert.ok(!JSON.stringify(payload).includes("password_hash"));
  assert.equal((await restore({ payload })).status, 200);
  assert.deepEqual(await counts(), saved);
});

test("a restore that fails changes nothing", async () => {
  const saved = await counts();
  const payload = { metadata: { platform: "ShopERP", schemaVersion: "1.0.0" }, tables: legacyTables() };

  // The rows only turn out to be wrong after the old data is already deleted.
  payload.tables.sale_items[0].sale_id = 999;
  assert.ok((await restore({ payload })).status >= 400);
  assert.deepEqual(await counts(), saved);

  const altered = await download({ raw: true });
  altered.tables.products[0].stock = 5000;
  assert.equal((await restore({ payload: altered })).status, 422);
  assert.deepEqual(await counts(), saved);
});

test("a snapshot on the server can be restored, downloaded and deleted", async () => {
  const saved = await counts();
  const { snapshot } = await admin.ok("POST", "/api/backup/snapshots", { name: "before-sale" });
  await addProduct(admin);
  assert.equal((await restore({ snapshotFilename: snapshot.filename })).status, 200);
  assert.deepEqual(await counts(), saved);

  const { snapshots } = await admin.ok("GET", "/api/backup/snapshots");
  assert.ok(snapshots.some((item: { isSafetySnapshot?: boolean }) => item.isSafetySnapshot));
  assert.equal((await admin.send("GET", `/api/backup/snapshots/${snapshot.filename}`)).status, 200);
  await admin.ok("DELETE", `/api/backup/snapshots/${snapshot.filename}`);
  assert.equal((await admin.send("GET", `/api/backup/snapshots/${snapshot.filename}`)).status, 404);
  assert.equal((await restore({ snapshotFilename: "../../package.json" })).status, 404);
});

test("a backup of the first version gets the new ledger", async () => {
  const payload = { metadata: { platform: "ShopERP", schemaVersion: "1.0.0", createdAt: "2025-02-01T00:00:00Z" }, tables: legacyTables() };
  const result = await restore({ payload });
  assert.equal(result.status, 200, result.message);
  const sales = await query("SELECT original_total FROM sales ORDER BY id");
  const payments = await query("SELECT CONCAT(sale_id, ' ', kind, ' ', amount) AS entry FROM payment_entries");
  assert.deepEqual(sales.map((row) => Number(row.original_total)), EXPECTED_LEGACY_LEDGER.totals);
  assert.deepEqual(payments.map((row) => row.entry).sort(), EXPECTED_LEGACY_LEDGER.payments);
  assert.deepEqual(await brokenLedgerRules(), []);
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { connect } from "../../scripts/db-connection";
import { migrateDatabase } from "../../lib/server/schema/migrate";
import { dropAllTables } from "./database";
import { EXPECTED_LEGACY_LEDGER, legacyTables } from "./legacy-data";
import { brokenLedgerRules, query } from "./support";

test("a database of the first version keeps its history when it is updated", async () => {
  const connection = await connect({ multipleStatements: true });
  try {
    await dropAllTables(connection);
    await connection.query(readFileSync("database/migrations/001_init.sql", "utf8"));
    await connection.query("DELETE FROM role_permissions; DELETE FROM site_settings");
    for (const [table, rows] of Object.entries(legacyTables())) {
      for (const row of rows) await connection.query("INSERT INTO ?? SET ?", [table, row]);
    }

    await migrateDatabase(connection);
    const check = async () => {
      const sales = await query("SELECT original_total FROM sales ORDER BY id");
      const payments = await query("SELECT CONCAT(sale_id, ' ', kind, ' ', amount) AS entry FROM payment_entries");
      assert.deepEqual(sales.map((row) => Number(row.original_total)), EXPECTED_LEGACY_LEDGER.totals);
      assert.deepEqual(payments.map((row) => row.entry).sort(), EXPECTED_LEGACY_LEDGER.payments);
      assert.deepEqual(await brokenLedgerRules(), []);
    };
    await check();

    // Changes made by the shop have to survive the next update.
    await query("UPDATE role_permissions SET can_edit = 1 WHERE module_key = 'sales'");
    await migrateDatabase(connection);
    await check();
    assert.equal((await query("SELECT can_edit FROM role_permissions WHERE module_key = 'sales'"))[0].can_edit, 1);
  } finally {
    await connection.end();
  }
});

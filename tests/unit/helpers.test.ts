import assert from "node:assert/strict";
import { test } from "node:test";
import { barcodeBars, canBeBarcode } from "../../lib/barcode";
import { escapeHtml } from "../../lib/html";
import { safeNextPath } from "../../lib/safe-next-path";
import { businessDateKey, businessRange, dayKeys, isValidDateKey, localTimeSql } from "../../lib/server/business-time";

test("sign-in only continues to a page of this app", () => {
  assert.equal(safeNextPath("/sales?page=2"), "/sales?page=2");
  for (const path of ["//example.org", "/\\example.org", "https://example.org", "/\t/example.org", "javascript:alert(1)", "", null]) {
    assert.equal(safeNextPath(path), "/dashboard", String(path));
  }
});

test("a shop day starts at midnight on the shop's clock", () => {
  const range = businessRange("2026-01-01", "2026-01-02", "Asia/Dhaka");
  assert.equal(range.start.toISOString(), "2025-12-31T18:00:00.000Z");
  assert.equal(range.end.toISOString(), "2026-01-02T18:00:00.000Z");
  assert.deepEqual(dayKeys(range), ["2026-01-01", "2026-01-02"]);
  assert.equal(businessDateKey(new Date("2026-01-01T18:30:00Z"), "Asia/Dhaka"), "2026-01-02");
});

test("a day on which the clock changes is 23 hours long", () => {
  const range = businessRange("2026-03-29", "2026-03-29", "Europe/Berlin");
  assert.equal((range.end.getTime() - range.start.getTime()) / 3_600_000, 23);
  assert.match(localTimeSql("created_at", range), /'2026-03-29 01:00:00' THEN 60 ELSE 120/);
});

test("dates that do not exist are refused", () => {
  assert.equal(isValidDateKey("2024-02-29"), true);
  assert.equal(isValidDateKey("2025-02-29"), false);
  assert.equal(isValidDateKey("2025-2-1"), false);
});

test("text cannot become HTML", () => {
  assert.equal(escapeHtml(`<img src="x" onerror='a&b'>`).includes("<"), false);
});

test("a barcode has the right length and refuses letters it cannot hold", () => {
  // Every symbol is 11 units wide, the stop symbol 13, with 10 empty units on both sides.
  assert.equal(barcodeBars("SKU-1").width, 20 + 11 * 7 + 13);
  assert.equal(canBeBarcode("চাল"), false);
  assert.throws(() => barcodeBars(""));
});

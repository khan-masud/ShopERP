import assert from "node:assert/strict";
import { test } from "node:test";
import { saleNumber } from "../../lib/idempotency-key";
import { searchCatalog, type PosProduct } from "../../lib/offline/catalog";
import { priceSale } from "../../lib/pricing";
import { formatQuantity, hasQuantityPrecision, isMeasuredUnit, parseQuantity, roundQuantity } from "../../lib/quantity";

test("a quantity is read with three decimals, or as a whole number", () => {
  assert.equal(parseQuantity("1.2345", true), 1.235);
  assert.equal(parseQuantity("2.9", false), 2);
  assert.equal(parseQuantity("", true), null);
  assert.equal(parseQuantity("1.2.3", true), null);
  assert.equal(roundQuantity(0.1 + 0.2), 0.3);
  assert.ok(hasQuantityPrecision(12345.678));
  assert.ok(!hasQuantityPrecision(0.0001));
});

test("a quantity is shown without needless zeros", () => {
  assert.equal(formatQuantity("1.250", "kg"), "1.25 kg");
  assert.equal(formatQuantity("3.000"), "3");
});

test("units that are weighed or measured are known", () => {
  assert.ok(isMeasuredUnit(" KG "));
  assert.ok(isMeasuredUnit("লিটার"));
  assert.ok(!isMeasuredUnit("pcs"));
});

test("parts of a kilogram are priced to the paisa", () => {
  const lines = [
    { unitPrice: 85, quantity: 1.235 },
    { unitPrice: 160, quantity: 0.5 },
  ];
  assert.equal(priceSale({ lines, vatPercent: 0, vatMode: "exclusive", roundTotal: false }).total, 184.98);
});

test("a sale number can be read aloud and does not repeat", () => {
  const numbers = new Set(Array.from({ length: 2000 }, saleNumber));
  assert.equal(numbers.size, 2000);
  for (const number of numbers) assert.match(number, /^[2-9A-HJ-NP-Z]{4}(-[2-9A-HJ-NP-Z]{4}){2}$/);
});

test("the list on the device is searched like the server does", () => {
  const product = (id: string, name: string, category: string, stock: number): PosProduct => ({
    id, name, category, sku: `SKU-${id}`, unit: "pcs", allow_fraction: 0, sell_price: "10.00", stock, min_stock: 1,
  });
  const products = [product("1", "Miniket Rice", "Food", 5), product("2", "Rice Oil", "Food", 0), product("3", "Soap", "Care", 9)];

  const found = searchCatalog(products, { text: "rice", inStockOnly: true, page: 1, pageSize: 10 });
  assert.deepEqual(found.products.map((item) => item.id), ["1"]);
  assert.equal(searchCatalog(products, { text: "sku-3", page: 1, pageSize: 10 }).products[0].name, "Soap");
  const second = searchCatalog(products, { page: 2, pageSize: 2 });
  assert.deepEqual([second.products.length, second.pagination.total_pages], [1, 2]);
});

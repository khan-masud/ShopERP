import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import type { ApiSession } from "../support/api";
import { addProduct, adminSession, brokenLedgerRules, newPhone, newSession, query, setSettings, stockOf } from "./support";

const PASSWORD = "Staffpass123";
let admin: ApiSession;
let mainBranch: string;
let otherBranch: string;

before(async () => {
  admin = await adminSession();
  mainBranch = (await admin.ok("GET", "/api/branches")).current_branch_id;
  otherBranch = (await admin.ok("POST", "/api/branches", { name: `Mirpur ${randomUUID().slice(0, 6)}` })).id;
});

after(async () => {
  assert.deepEqual(await brokenLedgerRules(), []);
});

async function addStaff(branchId = mainBranch) {
  const email = `staff-${randomUUID().slice(0, 8)}@example.com`;
  const { user } = await admin.ok("POST", "/api/users", { name: "Till", email, password: PASSWORD, branch_id: branchId });
  return { id: user.id as string, session: await newSession().login(email, PASSWORD) };
}

const branchStock = async (productId: string, branchId: string) =>
  Number((await query("SELECT stock FROM branch_stock WHERE product_id = ? AND branch_id = ?", [productId, branchId]))[0]?.stock ?? 0);
const buyPrice = async (productId: string) =>
  Number((await query("SELECT buy_price FROM products WHERE id = ?", [productId]))[0].buy_price);

describe("goods sold by weight", () => {
  test("sells and refunds parts of a kilogram to the last paisa", async () => {
    const rice = await addProduct(admin, { unit: "kg", sell_price: 65, buy_price: 50, stock: 10.5 });
    const sale = await admin.ok("POST", "/api/sales/checkout", {
      items: [{ product_id: rice.id, quantity: 1.275 }],
      paid: 100,
    });
    assert.deepEqual([sale.total, sale.change, sale.items[0].quantity], [82.88, 17.12, 1.275]);
    assert.equal(await stockOf(rice.id), 9.225);

    const { items } = await admin.ok("GET", `/api/sales/${sale.sale_id}`);
    const refund = (quantity: number) =>
      admin.ok("POST", `/api/sales/${sale.sale_id}/refund`, { items: [{ sale_item_id: items[0].id, quantity }] });
    const first = await refund(0.275);
    const last = await refund(1);
    assert.equal(Math.round((first.refund_amount + last.refund_amount) * 100) / 100, 82.88);
    assert.equal(await stockOf(rice.id), 10.5);
  });

  test("a product sold by the piece cannot be split", async () => {
    const soap = await addProduct(admin, { unit: "pcs", stock: 5 });
    const sell = (quantity: number) =>
      admin.send("POST", "/api/sales/checkout", { items: [{ product_id: soap.id, quantity }], paid: 500 });
    assert.equal((await sell(1.5)).status, 422);
    assert.equal((await sell(0.0001)).status, 422);
    assert.equal((await admin.send("POST", "/api/stock", { product_id: soap.id, change_type: "restock", quantity_change: 0.5 })).status, 422);
    assert.equal(await stockOf(soap.id), 5);
  });

  test("a product with part of a unit in stock cannot be set to whole units", async () => {
    const oil = await addProduct(admin, { unit: "liter", stock: 2.5 });
    const { products } = await admin.ok("GET", `/api/products?ids=${oil.id}`);
    const { name, category, unit, min_stock } = products[0];
    const body = { name, category, unit, min_stock, buy_price: 90, sell_price: 100, allow_fraction: false };
    assert.equal((await admin.send("PATCH", `/api/products/${oil.id}`, body)).status, 409);
  });
});

describe("branches", () => {
  test("goods move between branches and the total stays the same", async () => {
    const product = await addProduct(admin, { stock: 20 });
    const send = (quantity: number) =>
      admin.send("POST", "/api/stock/transfers", { to_branch_id: otherBranch, items: [{ product_id: product.id, quantity }] });
    assert.equal((await send(8)).status, 201);
    assert.equal((await send(13)).status, 400);
    assert.deepEqual([await branchStock(product.id, mainBranch), await branchStock(product.id, otherBranch)], [12, 8]);
    assert.equal(await stockOf(product.id), 20);
  });

  test("staff sell from their own branch and see only its sales", async () => {
    const product = await addProduct(admin, { stock: 10 });
    await admin.ok("POST", "/api/stock/transfers", { to_branch_id: otherBranch, items: [{ product_id: product.id, quantity: 3 }] });
    const { session } = await addStaff(otherBranch);
    const sell = (quantity: number) =>
      session.send("POST", "/api/sales/checkout", { items: [{ product_id: product.id, quantity }], paid: 1000 });

    assert.equal((await sell(4)).status, 400);
    const sale = await sell(2);
    assert.equal(sale.status, 201);
    assert.deepEqual([await branchStock(product.id, mainBranch), await branchStock(product.id, otherBranch)], [7, 1]);

    const own = await session.ok("GET", `/api/sales?branchId=${mainBranch}&pageSize=200`);
    assert.deepEqual(own.sales.map((row: { id: number }) => row.id), [sale.data.sale_id]);
    const main = await admin.ok("GET", `/api/sales?branchId=${mainBranch}&q=${sale.data.sale_id}`);
    assert.equal(main.sales.length, 0);

    // The other branch gives the goods and the money back, not this one.
    const { items } = await admin.ok("GET", `/api/sales/${sale.data.sale_id}`);
    const refund = { items: [{ sale_item_id: items[0].id, quantity: 1 }] };
    assert.equal((await admin.send("POST", `/api/sales/${sale.data.sale_id}/refund`, refund)).status, 409);
    assert.equal((await session.send("POST", `/api/sales/${sale.data.sale_id}/refund`, refund)).status, 201);
  });

  test("reports of the branches add up to the report of the shop", async () => {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());
    const total = async (branch: string) =>
      (await admin.ok("GET", `/api/reports/range?from=${today}&to=${today}&branchId=${branch}`)).summary;
    const { branches } = await admin.ok("GET", "/api/branches");
    const parts = await Promise.all(branches.map((branch: { id: string }) => total(branch.id)));
    const all = await total("all");
    for (const key of ["sales_total", "refund_total", "collected_total", "gross_profit", "net_profit"]) {
      const sum = parts.reduce((value, part) => value + part[key], 0);
      assert.ok(Math.abs(sum - all[key]) < 0.01, `${key}: ${sum} and ${all[key]}`);
    }
  });

  test("only an admin changes branches, and a branch in use stays open", async () => {
    const { id, session } = await addStaff(otherBranch);
    assert.equal((await session.send("POST", "/api/branches", { name: "Own branch" })).status, 403);
    assert.equal((await session.send("PUT", "/api/branches/current", { branch_id: mainBranch })).status, 403);
    const close = { name: `Mirpur ${id.slice(0, 6)}`, is_active: false };
    assert.equal((await admin.send("PUT", `/api/branches/${otherBranch}`, close)).status, 409);
    assert.equal((await admin.send("PUT", `/api/branches/${mainBranch}`, { ...close, name: "Main" })).status, 409);
  });

  test("an admin who changes branch sells from there", async () => {
    const product = await addProduct(admin, { stock: 4 });
    await admin.ok("PUT", "/api/branches/current", { branch_id: otherBranch });
    try {
      const { products } = await admin.ok("GET", `/api/products?ids=${product.id}`);
      assert.deepEqual([products[0].stock, products[0].total_stock], [0, 4]);
      const sale = { items: [{ product_id: product.id, quantity: 1 }], paid: 100 };
      assert.equal((await admin.send("POST", "/api/sales/checkout", sale)).status, 400);
    } finally {
      await admin.ok("PUT", "/api/branches/current", { branch_id: mainBranch });
    }
  });
});

describe("suppliers", () => {
  const addSupplier = async (openingDue = 0) =>
    (await admin.ok("POST", "/api/suppliers", { name: `Supplier ${randomUUID().slice(0, 8)}`, opening_due: openingDue })).id as string;
  const dueOf = async (id: string) => Number((await admin.ok("GET", `/api/suppliers/${id}`)).supplier.due);

  test("an order comes in parts, with its cost, its due and its payments", async () => {
    const supplier = await addSupplier(500);
    const product = await addProduct(admin, { stock: 10, buy_price: 90 });
    const { purchase_id: purchase } = await admin.ok("POST", "/api/purchases", {
      supplier_id: supplier,
      items: [{ product_id: product.id, quantity: 30, unit_cost: 98 }],
    });
    assert.deepEqual([await stockOf(product.id), await dueOf(supplier)], [10, 500]);

    const receive = (body: Record<string, unknown>) => admin.send("POST", `/api/purchases/${purchase}/receive`, body);
    const part = await receive({ items: [{ product_id: product.id, quantity: 10 }], payment: { amount: 300 } });
    assert.equal(part.data.status, "partial");
    assert.deepEqual([await stockOf(product.id), await buyPrice(product.id), await dueOf(supplier)], [20, 94, 1180]);

    const rest = await receive({ items: [{ product_id: product.id, quantity: 20, unit_cost: 100 }] });
    assert.equal(rest.data.status, "received");
    assert.deepEqual([await stockOf(product.id), await buyPrice(product.id), await dueOf(supplier)], [40, 97, 3180]);
    assert.equal((await receive({ items: [{ product_id: product.id, quantity: 1 }] })).status, 409);
    assert.equal((await admin.send("PATCH", `/api/purchases/${purchase}`, { action: "cancel" })).status, 409);

    const goBack = (quantity: number) =>
      admin.send("POST", `/api/purchases/${purchase}/return`, { items: [{ product_id: product.id, quantity }] });
    assert.equal((await goBack(31)).status, 400);
    assert.equal((await goBack(7)).status, 201);
    assert.equal((await goBack(23)).status, 201);
    // Everything went back, so only the opening due less the payment is left.
    assert.deepEqual([await stockOf(product.id), await dueOf(supplier)], [10, 200]);

    const { entries } = await admin.ok("GET", `/api/suppliers/${supplier}`);
    assert.equal(entries[0].due_after, 200);
    assert.equal(Math.round((entries.at(-1).due_after - entries.at(-1).change) * 100) / 100, 500);
  });

  test("goods bought at once go into stock, also from many tills", async () => {
    const supplier = await addSupplier();
    const product = await addProduct(admin, { stock: 0, unit: "kg" });
    const body = {
      supplier_id: supplier,
      receive_now: true,
      items: [{ product_id: product.id, quantity: 2.5, unit_cost: 40 }],
      payment: { amount: 60, method: "bkash" },
    };
    const results = await Promise.all(Array.from({ length: 8 }, () => admin.send("POST", "/api/purchases", body)));
    assert.deepEqual([...new Set(results.map((result) => result.status))], [201]);
    assert.deepEqual([await stockOf(product.id), await dueOf(supplier), await buyPrice(product.id)], [20, 320, 40]);
  });

  test("an advance can be paid and only that much comes back", async () => {
    const supplier = await addSupplier();
    const pay = (body: Record<string, unknown>) => admin.send("POST", `/api/suppliers/${supplier}/payments`, body);
    assert.equal((await pay({ amount: 100 })).data.due_after, -100);
    assert.equal((await pay({ amount: 150, kind: "refund" })).status, 400);
    assert.equal((await admin.send("DELETE", `/api/suppliers/${supplier}`)).status, 409);
    assert.equal((await pay({ amount: 100, kind: "refund" })).data.due_after, 0);
    assert.equal((await admin.send("DELETE", `/api/suppliers/${supplier}`)).status, 200);
  });

  test("a payment is not an expense, and goods are not a cost before they are sold", async () => {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());
    const load = async () => (await admin.ok("GET", `/api/reports/range?from=${today}&to=${today}`)).summary;
    const before = await load();
    const product = await addProduct(admin, { stock: 0 });
    await admin.ok("POST", "/api/purchases", {
      supplier_id: await addSupplier(),
      receive_now: true,
      items: [{ product_id: product.id, quantity: 10, unit_cost: 80 }],
      payment: { amount: 800 },
    });
    const later = await load();
    assert.equal(later.net_profit, before.net_profit);
    assert.equal(later.supplier_purchases - before.supplier_purchases, 800);
    assert.equal(later.supplier_payments - before.supplier_payments, 800);
  });

  test("staff need permission", async () => {
    const { session } = await addStaff();
    for (const path of ["/api/suppliers", "/api/purchases"]) {
      assert.equal((await session.send("GET", path)).status, 403);
    }
  });
});

describe("shifts", () => {
  test("the drawer is what came in minus what went out", async () => {
    const { session } = await addStaff();
    const product = await addProduct(admin, { stock: 50 });
    const { shift_id: shift } = await session.ok("POST", "/api/shifts", { opening_cash: 1000 });
    assert.equal((await session.send("POST", "/api/shifts", { opening_cash: 1 })).status, 409);

    const phone = newPhone();
    const sell = (body: Record<string, unknown>) =>
      session.ok("POST", "/api/sales/checkout", { items: [{ product_id: product.id, quantity: 2 }], customer_phone: phone, ...body });
    const cashSale = await sell({ paid: 500 });
    await sell({ payments: [{ method: "bkash", amount: 120 }, { method: "cash", amount: 30 }] });
    await session.ok("POST", `/api/customers/phone/${phone}/due-payment`, { amount: 50 });
    const { items } = await session.ok("GET", `/api/sales/${cashSale.sale_id}`);
    await session.ok("POST", `/api/sales/${cashSale.sale_id}/refund`, { items: [{ sale_item_id: items[0].id, quantity: 1 }] });
    const cash = (body: Record<string, unknown>) => session.send("POST", `/api/shifts/${shift}/cash`, body);
    assert.equal((await cash({ direction: "in", amount: 200, reason: "Small change" })).status, 201);
    assert.equal((await cash({ direction: "out", amount: 80, reason: "Tea" })).status, 201);
    assert.equal((await cash({ direction: "out", amount: 80, reason: "Tea", expense_category: "Other" })).status, 403);

    // 1000 + 200 sale + 30 + 50 due - 100 refund + 200 - 80
    const { current } = await session.ok("GET", "/api/shifts/current");
    assert.equal(current.cash.expected_cash, 1300);

    const other = await addStaff();
    assert.equal((await other.session.send("GET", `/api/shifts/${shift}`)).status, 404);
    assert.equal((await other.session.send("POST", `/api/shifts/${shift}/close`, { counted_cash: 0 })).status, 404);

    const closed = await session.ok("POST", `/api/shifts/${shift}/close`, { counted_cash: 1290, note: "10 short" });
    assert.deepEqual([closed.expected_cash, closed.difference], [1300, -10]);
    assert.equal((await session.send("POST", `/api/shifts/${shift}/close`, { counted_cash: 1 })).status, 409);
    assert.equal((await cash({ direction: "in", amount: 1, reason: "Late" })).status, 409);
  });

  test("a supplier and an expense can be paid from the drawer", async () => {
    const { shift_id: shift } = await admin.ok("POST", "/api/shifts", { opening_cash: 500 });
    assert.equal((await admin.send("PUT", "/api/branches/current", { branch_id: otherBranch })).status, 409);
    const { id: supplier } = await admin.ok("POST", "/api/suppliers", { name: `Milk ${randomUUID().slice(0, 8)}`, opening_due: 90 });
    await admin.ok("POST", `/api/suppliers/${supplier}/payments`, { amount: 90, from_drawer: true });
    const { expense_id: expense } = await admin.ok("POST", `/api/shifts/${shift}/cash`, {
      direction: "out", amount: 60, reason: "Van", expense_category: "Transport",
    });
    const expected = async () => (await admin.ok("GET", `/api/shifts/${shift}`)).cash.expected_cash;
    assert.equal(await expected(), 350);

    const body = { title: "Van", category: "Transport", expense_date: "2026-01-01" };
    await admin.ok("PUT", `/api/expenses/${expense}`, { ...body, amount: 70 });
    assert.equal(await expected(), 340);
    await admin.ok("POST", `/api/shifts/${shift}/close`, { counted_cash: 340 });
    assert.equal((await admin.send("PUT", `/api/expenses/${expense}`, { ...body, amount: 10 })).status, 409);
    assert.equal((await admin.send("DELETE", `/api/expenses/${expense}`)).status, 409);
  });

  test("a shop can require a shift before money is taken", async () => {
    const product = await addProduct(admin);
    const sale = { items: [{ product_id: product.id, quantity: 1 }], paid: 100 };
    const { session } = await addStaff();
    await setSettings(admin, { is_shift_required: true });
    try {
      assert.equal((await session.send("POST", "/api/sales/checkout", sale)).status, 409);
      await session.ok("POST", "/api/shifts", { opening_cash: 0 });
      assert.equal((await session.send("POST", "/api/sales/checkout", sale)).status, 201);
    } finally {
      await setSettings(admin, { is_shift_required: false });
    }
  });
});

describe("sales made offline", () => {
  const offlineSale = (productId: string, changes: Record<string, unknown> = {}) => ({
    items: [{ product_id: productId, quantity: 2, unit_price: 100 }],
    paid: 200,
    expected_total: 200,
    client_ref: `TILL-${randomUUID().slice(0, 12)}`,
    offline: {
      sold_at: new Date(Date.now() - 3 * 3_600_000).toISOString(),
      branch_id: mainBranch,
    },
    ...changes,
  });
  const send = (body: unknown) => admin.send("POST", "/api/sales/checkout", body);

  test("is saved once, at the time it was made", async () => {
    const product = await addProduct(admin, { stock: 10 });
    const body = offlineSale(product.id);
    const results = await Promise.all([send(body), send(body), send(body)]);
    const saved = results.filter((result) => result.status < 300);
    assert.ok(saved.length >= 1);
    const again = await send(body);
    assert.equal(again.status, 200);
    assert.equal(new Set([...saved, again].map((result) => result.data.sale_id)).size, 1);
    assert.equal(await stockOf(product.id), 8);

    const { sale } = await admin.ok("GET", `/api/sales/${again.data.sale_id}`);
    assert.equal(sale.client_ref, body.client_ref);
    assert.ok(Math.abs(new Date(sale.created_at).getTime() - new Date(body.offline.sold_at).getTime()) < 1000);
  });

  test("does not repeat a sale whose first answer was lost", async () => {
    const product = await addProduct(admin, { stock: 10 });
    const { offline, ...online } = offlineSale(product.id);
    const headers = { "Idempotency-Key": online.client_ref };
    const first = await admin.send("POST", "/api/sales/checkout", online, headers);
    const second = await admin.send("POST", "/api/sales/checkout", { ...online, offline }, headers);
    assert.deepEqual([first.status, second.status], [201, 200]);
    assert.equal(second.data.sale_id, first.data.sale_id);
    assert.equal(await stockOf(product.id), 8);
  });

  test("keeps the price the customer paid, but not an invented one", async () => {
    const product = await addProduct(admin, { stock: 10 });
    const fields = { name: "Test product", category: "Grocery", unit: "pcs", buy_price: 90, sell_price: 120, min_stock: 5 };
    await admin.ok("PATCH", `/api/products/${product.id}`, fields);
    assert.equal((await send(offlineSale(product.id))).data.total, 200);
    const invented = { items: [{ product_id: product.id, quantity: 2, unit_price: 1 }], paid: 2, expected_total: 2 };
    assert.equal((await send(offlineSale(product.id, invented))).status, 409);
    // Without a connection problem the price always comes from the shop.
    assert.equal((await send({ ...offlineSale(product.id), offline: undefined })).status, 409);
  });

  test("is saved when the stock ran out in the meantime", async () => {
    const product = await addProduct(admin, { stock: 1 });
    assert.equal((await send(offlineSale(product.id))).status, 201);
    assert.equal(await stockOf(product.id), -1);
    await admin.ok("POST", "/api/stock", { product_id: product.id, change_type: "adjustment", quantity_change: 1 });
  });

  test("corrects the shift it belongs to, also after that was closed", async () => {
    const { session } = await addStaff();
    const product = await addProduct(admin, { stock: 10 });
    const { shift_id: shift } = await session.ok("POST", "/api/shifts", { opening_cash: 100 });
    await query("UPDATE shifts SET opened_at = DATE_SUB(UTC_TIMESTAMP(), INTERVAL 5 HOUR) WHERE id = ?", [String(shift)]);
    await session.ok("POST", `/api/shifts/${shift}/close`, { counted_cash: 300 });
    await session.ok("POST", "/api/sales/checkout", offlineSale(product.id));
    const { shift: closed } = await admin.ok("GET", `/api/shifts/${shift}`);
    assert.deepEqual([Number(closed.expected_cash), Number(closed.counted_cash)], [300, 300]);
  });

  test("cannot be old or from another branch", async () => {
    const product = await addProduct(admin);
    const old = offlineSale(product.id);
    old.offline.sold_at = new Date(Date.now() - 20 * 86_400_000).toISOString();
    assert.equal((await send(old)).status, 422);
    const { session } = await addStaff(otherBranch);
    assert.equal((await session.send("POST", "/api/sales/checkout", offlineSale(product.id))).status, 409);
  });
});

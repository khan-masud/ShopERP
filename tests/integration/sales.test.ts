import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { ApiSession } from "../support/api";
import { addProduct, adminSession, brokenLedgerRules, newPhone, query, setSettings, stockOf } from "./support";

let admin: ApiSession;

before(async () => {
  admin = await adminSession();
});

after(async () => {
  assert.deepEqual(await brokenLedgerRules(), []);
});

const checkout = (body: Record<string, unknown>, headers?: HeadersInit) =>
  admin.send("POST", "/api/sales/checkout", body, headers);

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());
const report = () => admin.ok("GET", `/api/reports/range?from=${today()}&to=${today()}`);

async function refundLines(saleId: number, quantities?: number[]) {
  const { items } = await admin.ok("GET", `/api/sales/${saleId}`);
  return items.map((item: { id: string; quantity: number }, index: number) => ({
    sale_item_id: item.id,
    quantity: quantities?.[index] ?? item.quantity,
  }));
}

describe("checkout", () => {
  test("takes stock and gives change", async () => {
    const product = await addProduct(admin, { stock: 10 });
    const { status, data } = await checkout({ items: [{ product_id: product.id, quantity: 3 }], paid: 500 });
    assert.equal(status, 201);
    assert.deepEqual([data.total, data.paid, data.change, data.due], [300, 300, 200, 0]);
    assert.equal(await stockOf(product.id), 7);
  });

  test("never sells more than the stock, also when a product is on two lines", async () => {
    const product = await addProduct(admin, { stock: 5 });
    const line = { product_id: product.id, quantity: 5 };
    assert.equal((await checkout({ items: [line, line], paid: 1000 })).status, 400);
    assert.equal(await stockOf(product.id), 5);
  });

  test("a walk-in customer cannot leave a due", async () => {
    const product = await addProduct(admin);
    const items = [{ product_id: product.id, quantity: 1 }];
    assert.equal((await checkout({ items, paid: 40 })).status, 422);
    assert.equal((await checkout({ items, paid: 40, customer_phone: newPhone() })).data.due, 60);
  });

  test("a repeated request makes one sale", async () => {
    const product = await addProduct(admin, { stock: 10 });
    const body = { items: [{ product_id: product.id, quantity: 1 }], paid: 100 };
    const headers = { "Idempotency-Key": `test-${product.id}` };
    const first = await checkout(body, headers);
    const second = await checkout(body, headers);
    assert.deepEqual([first.status, second.status], [201, 200]);
    assert.equal(first.data.sale_id, second.data.sale_id);
    assert.equal(await stockOf(product.id), 9);
    assert.equal((await checkout({ ...body, paid: 200 }, headers)).status, 409);
  });

  test("many tills can sell the same products at once", async () => {
    const products = [await addProduct(admin), await addProduct(admin), await addProduct(admin)];
    const results = await Promise.all(
      Array.from({ length: 16 }, (_, index) => {
        const items = products.map((product) => ({ product_id: product.id, quantity: 1 }));
        return checkout({ items: index % 2 ? items : items.reverse(), paid: 300 });
      }),
    );
    assert.deepEqual([...new Set(results.map((result) => result.status))], [201]);
    for (const product of products) assert.equal(await stockOf(product.id), 84);
  });

  test("stops when the price has changed since the cashier saw it", async () => {
    const product = await addProduct(admin);
    const items = [{ product_id: product.id, quantity: 1 }];
    assert.equal((await checkout({ items, paid: 90, expected_total: 90 })).status, 409);
  });

  test("records split payments", async () => {
    const product = await addProduct(admin);
    const { data } = await checkout({
      items: [{ product_id: product.id, quantity: 2 }],
      payments: [
        { method: "cash", amount: 50 },
        { method: "bkash", amount: 150, reference: "TRX1" },
      ],
    });
    const rows = await query("SELECT method, amount FROM payment_entries WHERE sale_id = ? ORDER BY method", [data.sale_id]);
    assert.deepEqual(rows.map((row) => [row.method, Number(row.amount)]), [["bkash", 150], ["cash", 50]]);
  });

  test("adds VAT on top and rounds the bill when the shop asks for it", async () => {
    await setSettings(admin, { vat_percent: 7.5, vat_mode: "exclusive", is_pos_rounding_enabled: true });
    try {
      const product = await addProduct(admin, { sell_price: 99.5 });
      const { data } = await checkout({ items: [{ product_id: product.id, quantity: 1 }], paid: 107 });
      assert.deepEqual([data.vat_amount, data.rounding_amount, data.total], [7.46, 0.04, 107]);
      const refund = await admin.ok("POST", `/api/sales/${data.sale_id}/refund`, { items: await refundLines(data.sale_id) });
      assert.equal(refund.refund_amount, 107);
    } finally {
      await setSettings(admin, { vat_percent: 0, vat_mode: "inclusive", is_pos_rounding_enabled: false });
    }
  });
});

describe("refunds and due payments", () => {
  test("refunds a discounted sale to the last paisa, one unit at a time", async () => {
    const products = [
      await addProduct(admin, { sell_price: 33.33, stock: 10 }),
      await addProduct(admin, { sell_price: 95.67, stock: 10 }),
    ];
    const { data } = await checkout({
      items: products.map((product) => ({ product_id: product.id, quantity: 3 })),
      discount_amount: 17.77,
      paid: 1000,
    });

    let refunded = 0;
    for (let round = 0; round < 3; round += 1) {
      const result = await admin.ok("POST", `/api/sales/${data.sale_id}/refund`, {
        items: await refundLines(data.sale_id, [1, 1]),
      });
      refunded += result.refund_amount;
    }
    assert.equal(refunded.toFixed(2), data.total.toFixed(2));
    for (const product of products) assert.equal(await stockOf(product.id), 10);
  });

  test("a refund lowers the due before any money is handed back", async () => {
    const product = await addProduct(admin);
    const { data } = await checkout({
      items: [{ product_id: product.id, quantity: 10 }],
      paid: 600,
      customer_phone: newPhone(),
    });
    const first = await admin.ok("POST", `/api/sales/${data.sale_id}/refund`, { items: await refundLines(data.sale_id, [3]) });
    assert.deepEqual([first.cash_returned, first.sale_due_after], [0, 100]);
    const second = await admin.ok("POST", `/api/sales/${data.sale_id}/refund`, { items: await refundLines(data.sale_id, [2]) });
    assert.deepEqual([second.cash_returned, second.sale_due_after], [100, 0]);
  });

  test("rejects a refund of more than was sold", async () => {
    const product = await addProduct(admin);
    const { data } = await checkout({ items: [{ product_id: product.id, quantity: 1 }], paid: 100 });
    const result = await admin.send("POST", `/api/sales/${data.sale_id}/refund`, { items: await refundLines(data.sale_id, [2]) });
    assert.equal(result.status, 400);
  });

  test("a customer payment settles the oldest sales first", async () => {
    const product = await addProduct(admin);
    const phone = newPhone();
    const items = [{ product_id: product.id, quantity: 1 }];
    const older = await checkout({ items, paid: 0, customer_phone: phone });
    const newer = await checkout({ items, paid: 0, customer_phone: phone });
    await admin.ok("POST", `/api/customers/phone/${phone}/due-payment`, { amount: 130, method: "nagad" });
    const rows = await query("SELECT id, due FROM sales WHERE id IN (?, ?) ORDER BY id", [older.data.sale_id, newer.data.sale_id]);
    assert.deepEqual(rows.map((row) => Number(row.due)), [0, 70]);
    assert.equal((await admin.send("POST", `/api/customers/phone/${phone}/due-payment`, { amount: 71 })).status, 400);
  });
});

describe("reports", () => {
  test("follow the money of one sale from discount to refund", async () => {
    const before = (await report()).summary;
    const change = async () => {
      const now = (await report()).summary;
      return (key: string) => Math.round((now[key] - before[key]) * 100) / 100;
    };

    const product = await addProduct(admin, { buy_price: 80, sell_price: 90 });
    const phone = newPhone();
    // 10 pieces cost 800 and are sold for 900 less 150, so the shop loses 50.
    const { data } = await checkout({
      items: [{ product_id: product.id, quantity: 10 }],
      discount_amount: 150,
      paid: 250,
      customer_phone: phone,
    });
    assert.equal(data.below_cost, true);
    let moved = await change();
    assert.deepEqual(["sales_total", "gross_profit", "collected_total"].map(moved), [750, -50, 250]);

    await admin.ok("POST", `/api/sales/${data.sale_id}/due-payment`, { amount: 500 });
    moved = await change();
    assert.deepEqual(["sales_total", "due_collected", "collected_total"].map(moved), [750, 500, 750]);

    await admin.ok("POST", `/api/sales/${data.sale_id}/refund`, { items: await refundLines(data.sale_id) });
    moved = await change();
    assert.deepEqual(["sales_total", "gross_profit", "collected_total", "refund_total"].map(moved), [0, 0, 0, 750]);
  });

  test("a purchase expense is not counted as a cost twice", async () => {
    const before = (await report()).summary;
    const expense = { note: "", expense_date: today() };
    await admin.ok("POST", "/api/expenses", { ...expense, title: "New stock", amount: 400, category: "Purchase" });
    await admin.ok("POST", "/api/expenses", { ...expense, title: "Shop rent", amount: 30, category: "Rent" });
    const after = (await report()).summary;
    assert.equal(after.expense_total - before.expense_total, 430);
    assert.equal(Math.round(after.net_profit - before.net_profit), -30);
  });

  test("a refund does not change the day the sale was made", async () => {
    const product = await addProduct(admin);
    const { data } = await checkout({ items: [{ product_id: product.id, quantity: 1 }], paid: 100 });
    await query("UPDATE sales SET created_at = '2024-03-01 18:30:00' WHERE id = ?", [data.sale_id]);
    await query("UPDATE payment_entries SET created_at = '2024-03-01 18:30:00' WHERE sale_id = ?", [data.sale_id]);
    await admin.ok("POST", `/api/sales/${data.sale_id}/refund`, { items: await refundLines(data.sale_id) });

    // 18:30 UTC is already the next morning in Dhaka.
    const { trend } = await admin.ok("GET", "/api/reports/range?from=2024-03-01&to=2024-03-02");
    assert.deepEqual(trend.map((day: { sales_total: number }) => day.sales_total), [0, 100]);
  });

  test("every report template opens and all its pages add up", async () => {
    for (const template of ["selling", "due", "stock", "expense", "customer", "profit", "payment"]) {
      const path = `/api/reports/template?template=${template}&from=2024-01-01&to=${today()}`;
      const first = await admin.ok("GET", `${path}&page=1&pageSize=5`);
      let rows = 0;
      for (let page = 1; page <= first.pagination.total_pages; page += 1) {
        const data = await admin.ok("GET", `${path}&page=${page}&pageSize=5`);
        rows += data.table.rows.length;
      }
      assert.equal(rows, first.pagination.total_rows, template);
    }
  });
});

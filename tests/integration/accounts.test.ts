import assert from "node:assert/strict";
import { before, describe, test } from "node:test";
import type { ApiSession } from "../support/api";
import { addProduct, ADMIN, adminSession, newSession, query } from "./support";

let admin: ApiSession;
const PASSWORD = "Staffpass123";
let staffCount = 0;

before(async () => {
  admin = await adminSession();
});

async function addStaff() {
  staffCount += 1;
  const email = `staff${staffCount}@example.com`;
  const { user } = await admin.ok("POST", "/api/users", { name: "Staff", email, password: PASSWORD });
  return { id: user.id as string, email, session: await newSession().login(email, PASSWORD) };
}

async function allowStaff(modules: Record<string, string[]>) {
  const actions = ["view", "add", "edit", "delete"];
  await admin.ok("PUT", "/api/permissions", {
    permissions: ["dashboard", "products", "customers", "sales", "reports", "analytics", "expenses", "audit", "stock", "suppliers", "shifts"].map(
      (module_key) => ({
        module_key,
        ...Object.fromEntries(actions.map((action) => [`can_${action}`, modules[module_key]?.includes(action) ?? false])),
      }),
    ),
  });
}

describe("where a request comes from", () => {
  const expense = { title: "Tea", amount: 10, category: "Other", note: "", expense_date: "2025-01-01" };
  const from = (origin: string) => admin.send("POST", "/api/expenses", expense, { Origin: origin });

  test("the configured address and the address in use may save", async () => {
    assert.equal((await from("https://shop.example.com")).status, 201);
    assert.equal((await from(process.env.TEST_BASE_URL!)).status, 201);
  });

  test("another site may not save, sign in, or restore", async () => {
    const headers = { Origin: "https://other.example.net" };
    assert.equal((await from(headers.Origin)).status, 403);
    assert.equal((await newSession().send("POST", "/api/auth/login", ADMIN, headers)).status, 403);
    assert.equal((await admin.send("POST", "/api/backup/restore", { payload: {} }, headers)).status, 403);
    assert.equal((await from("null")).status, 403);
  });
});

describe("sessions", () => {
  test("signing out ends the session at once, also for a copied cookie", async () => {
    const session = await adminSession();
    const copy = newSession();
    session.cookies.forEach((value, name) => copy.cookies.set(name, value));
    assert.equal((await copy.send("GET", "/api/auth/me")).status, 200);
    await session.ok("POST", "/api/auth/logout");
    assert.equal((await copy.send("GET", "/api/auth/me")).status, 401);
    assert.equal((await copy.send("POST", "/api/auth/refresh")).status, 401);
  });

  test("a session is renewed, and using a very old token again ends it", async () => {
    const session = await adminSession();
    const old = newSession();
    session.cookies.forEach((value, name) => old.cookies.set(name, value));
    await session.ok("POST", "/api/auth/refresh");
    assert.equal((await session.send("GET", "/api/auth/me")).status, 200);

    await query("UPDATE user_refresh_tokens SET revoked_at = NOW() - INTERVAL 10 MINUTE WHERE revoked_at IS NOT NULL");
    assert.equal((await old.send("POST", "/api/auth/refresh")).status, 401);
    assert.equal((await session.send("GET", "/api/auth/me")).status, 401);
  });

  test("changing the password keeps this session and ends the others", async () => {
    const staff = await addStaff();
    const other = await newSession().login(staff.email, PASSWORD);
    const change = { current_password: "wrong-password", new_password: "Newpass12345" };
    assert.equal((await staff.session.send("POST", "/api/auth/password", change)).status, 422);
    await staff.session.ok("POST", "/api/auth/password", { ...change, current_password: PASSWORD });
    assert.equal((await staff.session.send("GET", "/api/auth/me")).status, 200);
    assert.equal((await other.send("GET", "/api/auth/me")).status, 401);
    await newSession().login(staff.email, "Newpass12345");
  });

  test("sign-in is limited per account when the address keeps changing", async () => {
    const { email } = await addStaff();
    // The staff member has signed in from the test's own address, so guesses come from others.
    const statuses: number[] = [];
    for (let attempt = 1; attempt <= 22; attempt += 1) {
      const headers = { "X-Forwarded-For": `203.0.113.${attempt}` };
      statuses.push((await newSession().send("POST", "/api/auth/login", { email, password: "wrong-guess" }, headers)).status);
    }
    assert.equal(statuses[0], 401);
    assert.equal(statuses.at(-1), 429);
  });
});

describe("staff permissions", () => {
  test("backups are for admins only", async () => {
    const { session } = await addStaff();
    for (const [method, path, body] of [
      ["POST", "/api/backup/export", {}],
      ["POST", "/api/backup/restore", { payload: {} }],
      ["GET", "/api/backup/snapshots", undefined],
      ["POST", "/api/backup/snapshots", {}],
    ] as const) {
      assert.equal((await session.send(method, path, body)).status, 403, path);
    }
  });

  test("buying prices stay hidden and discounts have a limit", async () => {
    const product = await addProduct(admin);
    await allowStaff({ products: ["view"], sales: ["view", "add"] });
    const { settings } = await admin.ok("GET", "/api/settings");
    await admin.ok("PUT", "/api/settings", { ...settings, staff_max_discount_percent: 10 });

    const { session } = await addStaff();
    const list = await session.send("GET", "/api/products");
    assert.equal(list.status, 200);
    assert.ok(!list.text.includes("buy_price"));

    const items = [{ product_id: product.id, quantity: 1 }];
    const sell = (discount_percent: number) => session.send("POST", "/api/sales/checkout", { items, paid: 100, discount_percent });
    assert.equal((await sell(11)).status, 403);
    assert.equal((await sell(10)).status, 201);
  });

  test("a page without permission opens the first allowed page", async () => {
    await allowStaff({ stock: ["view"] });
    const { session } = await addStaff();
    assert.equal((await session.send("GET", "/dashboard")).headers.get("location"), "/stock");
    assert.equal((await session.send("GET", "/stock")).status, 200);
    await allowStaff({});
    assert.equal((await session.send("GET", "/dashboard")).headers.get("location"), "/no-access");
    assert.equal((await session.send("GET", "/no-access")).status, 200);
  });

  test("a removed staff member is signed out and can be added again", async () => {
    const staff = await addStaff();
    await admin.ok("DELETE", `/api/users/${staff.id}`);
    assert.equal((await staff.session.send("GET", "/api/auth/me")).status, 401);
    assert.equal((await admin.send("POST", "/api/users", { name: "Staff", email: staff.email, password: PASSWORD })).status, 201);
  });
});

test("wrong input gets a clear answer instead of a server error", async () => {
  const product = { name: "Soap", category: "Other", unit: "pcs", buy_price: 1, sell_price: 2, stock: 1, min_stock: 1 };
  const cases: Array<[string, unknown]> = [
    ["/api/products", { ...product, sku: "BAD-1", expiry_date: "2025-02-31" }],
    ["/api/products", { ...product, sku: "BAD-2", sell_price: 1e12 }],
    ["/api/sales/checkout", { items: [] }],
  ];
  for (const [path, body] of cases) {
    const { status, message } = await admin.send("POST", path, body);
    assert.ok(status >= 400 && status < 500, `${path}: ${status}`);
    assert.ok(message);
  }
  assert.equal((await admin.send("GET", "/api/reports/range?from=2025-02-31&to=2025-03-01")).status, 400);
});

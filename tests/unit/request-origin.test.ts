import assert from "node:assert/strict";
import { test } from "node:test";

// The settings are read when the modules load, so the tests load them afterwards.
process.env.APP_URL = "https://shop.example.com";
process.env.ALLOWED_ORIGINS = "";
process.env.TRUSTED_PROXY_HOPS = "1";

test("changes are accepted from the app's own addresses only", async () => {
  const { hasValidSameOrigin } = await import("../../lib/server/same-origin");
  const allowed = (headers: Record<string, string>) => hasValidSameOrigin(new Headers(headers));
  assert.equal(allowed({ origin: "https://shop.example.com", host: "internal:3000" }), true);
  assert.equal(allowed({ origin: "http://192.168.0.10:3000", host: "192.168.0.10:3000" }), true);
  assert.equal(allowed({ origin: "https://other.example.net", host: "192.168.0.10:3000" }), false);
  assert.equal(allowed({ origin: "null", host: "192.168.0.10:3000" }), false);
  assert.equal(allowed({ "sec-fetch-site": "cross-site", host: "192.168.0.10:3000" }), false);
  assert.equal(allowed({ host: "192.168.0.10:3000" }), true);
});

test("the address comes from the trusted proxy, not from the client", async () => {
  const { getClientIp } = await import("../../lib/server/client-ip");
  const address = (forwarded: string) => getClientIp({ headers: new Headers({ "x-forwarded-for": forwarded }) });
  assert.equal(address("1.2.3.4, 203.0.113.9"), "203.0.113.9");
  assert.equal(address("not an address"), null);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { allocate, priceRefund, priceSale, type VatMode } from "../../lib/pricing";
import { roundQuantity } from "../../lib/quantity";

const near = (actual: number, expected: number, message?: string) =>
  assert.ok(Math.abs(actual - expected) < 0.005, `${message ?? "amount"}: ${actual} is not ${expected}`);
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/** The same numbers on every run, so a failure can be repeated. */
function randomNumbers(seed: number) {
  let state = seed;
  return (max: number) => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return Math.floor((state / 2147483648) * max);
  };
}

test("allocate gives out the whole amount", () => {
  assert.deepEqual(allocate(10, [1, 1, 1]).map((part) => part.toFixed(2)), ["3.34", "3.33", "3.33"]);
  assert.deepEqual(allocate(10, [0, 0]), [0, 0]);
});

test("VAT is taken from the price or added to it", () => {
  const sale = { lines: [{ unitPrice: 115, quantity: 1 }], vatPercent: 15, roundTotal: false };
  const inclusive = priceSale({ ...sale, vatMode: "inclusive" });
  assert.deepEqual([inclusive.total, inclusive.vatAmount], [115, 15]);
  const exclusive = priceSale({ ...sale, vatMode: "exclusive" });
  assert.deepEqual([exclusive.total, exclusive.vatAmount], [132.25, 17.25]);
});

test("a discount never goes below zero", () => {
  const price = priceSale({ lines: [{ unitPrice: 10, quantity: 1 }], vatPercent: 0, vatMode: "inclusive", roundTotal: false, discountAmount: 50 });
  assert.deepEqual([price.discountAmount, price.total], [10, 0]);
});

test("any sale adds up, and returning it in any order gives back exactly the total", () => {
  const random = randomNumbers(7);

  for (let round = 0; round < 3000; round += 1) {
    // Goods sold by weight have grams, so quantities are counted in steps of 1 or 0.001.
    const perUnit = random(2) ? 1000 : 1;
    const steps = (quantity: number) => Math.round(quantity * perUnit);
    const vatMode: VatMode = random(2) ? "inclusive" : "exclusive";
    const goods = Array.from({ length: 1 + random(5) }, () => ({ unitPrice: (1 + random(50000)) / 100, quantity: (1 + random(6 * perUnit)) / perUnit }));
    const price = priceSale({ lines: goods, vatPercent: random(3) * 7.5, vatMode, roundTotal: Boolean(random(2)), discountPercent: random(101) });
    const vatOnTop = vatMode === "exclusive" ? price.vatAmount : 0;
    near(price.subtotal - price.discountAmount + vatOnTop + price.roundingAmount, price.total, "bill");
    near(sum(price.lineNets) + price.vatAmount, price.total, "lines");

    let sale = { subtotal: price.subtotal, discountAmount: price.discountAmount, vatAmount: price.vatAmount, vatMode, total: price.total };
    let lines = goods.map((line, index) => ({ unitPrice: line.unitPrice, remainingQuantity: line.quantity, remainingNet: price.lineNets[index] }));
    let returned = 0;

    while (lines.some((line) => line.remainingQuantity > 0)) {
      const quantities = lines.map((line) => random(steps(line.remainingQuantity) + 1) / perUnit);
      if (sum(quantities) === 0) continue;
      const refund = priceRefund({ sale, lines: lines.map((line, index) => ({ ...line, refundQuantity: quantities[index] })) });
      assert.ok(refund.refund >= 0 && refund.saleAfter.total >= 0, "amounts stay positive");
      near(sum(refund.lines.map((line) => line.refund)), refund.refund, "refund lines");
      returned += refund.refund;
      sale = { ...refund.saleAfter, vatMode };
      lines = lines.map((line, index) => ({
        ...line,
        remainingQuantity: roundQuantity(line.remainingQuantity - quantities[index]),
        remainingNet: line.remainingNet - refund.lines[index].net,
      }));
    }

    near(returned, price.total, "returned");
    near(sale.total, 0, "left over");
  }
});

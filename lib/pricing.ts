import { roundMoney } from "@/lib/money";

/**
 * All sale and refund arithmetic. The POS uses it to show a price and the server
 * uses it to charge, so both always agree.
 *
 * Two rules hold for every sale, and the reports depend on them:
 *   subtotal - discount + (VAT when it is added on top) + rounding = total
 *   the net amounts of all lines + VAT = total
 */

export type VatMode = "inclusive" | "exclusive";

export type PricingRules = {
  vatPercent: number;
  vatMode: VatMode;
  /** Round the bill to a whole unit of money. */
  roundTotal: boolean;
};

export type SalePriceInput = PricingRules & {
  lines: Array<{ unitPrice: number; quantity: number }>;
  discountPercent?: number;
  /** Wins over discountPercent when both are given. */
  discountAmount?: number;
};

export type SalePrice = {
  subtotal: number;
  discountAmount: number;
  discountPercent: number;
  vatAmount: number;
  roundingAmount: number;
  total: number;
  /** What the shop keeps from each line after discount and without VAT. */
  lineNets: number[];
};

const sum = (values: number[]) => roundMoney(values.reduce((total, value) => total + value, 0));

/** Splits an amount in proportion to the weights without losing a paisa. */
export function allocate(amount: number, weights: number[]): number[] {
  const totalWeight = weights.reduce((total, weight) => total + weight, 0);
  if (weights.length === 0 || totalWeight <= 0) {
    return weights.map(() => 0);
  }

  const shares = weights.map((weight) => roundMoney((amount * weight) / totalWeight));
  const largest = weights.indexOf(Math.max(...weights));
  shares[largest] = roundMoney(shares[largest] + amount - sum(shares));
  return shares;
}

export function priceSale(input: SalePriceInput): SalePrice {
  const grossLines = input.lines.map((line) => roundMoney(line.unitPrice * line.quantity));
  const subtotal = sum(grossLines);

  const requestedDiscount =
    input.discountAmount ?? (subtotal * Math.min(Math.max(input.discountPercent ?? 0, 0), 100)) / 100;
  const discountAmount = roundMoney(Math.min(Math.max(requestedDiscount, 0), subtotal));
  const afterDiscount = roundMoney(subtotal - discountAmount);

  const vatAmount = roundMoney(
    input.vatMode === "exclusive"
      ? (afterDiscount * input.vatPercent) / 100
      : (afterDiscount * input.vatPercent) / (100 + input.vatPercent),
  );
  const exactTotal = roundMoney(afterDiscount + (input.vatMode === "exclusive" ? vatAmount : 0));
  const total = input.roundTotal ? Math.round(exactTotal) : exactTotal;
  // A bill below half a unit can round to zero, and then no VAT was charged either.
  const chargedVat = Math.min(vatAmount, total);

  return {
    subtotal,
    discountAmount,
    discountPercent: subtotal > 0 ? roundMoney((discountAmount / subtotal) * 100) : 0,
    vatAmount: chargedVat,
    roundingAmount: roundMoney(
      total - (afterDiscount + (input.vatMode === "exclusive" ? chargedVat : 0)),
    ),
    total,
    lineNets: allocate(roundMoney(total - chargedVat), grossLines),
  };
}

export type RefundLineInput = {
  unitPrice: number;
  /** Quantity the customer still has. */
  remainingQuantity: number;
  /** Net amount not refunded yet. */
  remainingNet: number;
  /** Quantity coming back now; 0 for lines that are kept. */
  refundQuantity: number;
};

export type RefundInput = {
  sale: {
    subtotal: number;
    discountAmount: number;
    vatAmount: number;
    vatMode: VatMode;
    total: number;
  };
  /** Every line of the sale, including the ones that are kept. */
  lines: RefundLineInput[];
};

export type RefundPrice = {
  lines: Array<{ gross: number; net: number; refund: number }>;
  gross: number;
  vat: number;
  refund: number;
  saleAfter: {
    subtotal: number;
    discountAmount: number;
    vatAmount: number;
    roundingAmount: number;
    total: number;
  };
};

export function priceRefund({ sale, lines }: RefundInput): RefundPrice {
  const isFullReturn = lines.every((line) => line.refundQuantity === line.remainingQuantity);
  const grossLines = lines.map((line) => roundMoney(line.unitPrice * line.refundQuantity));
  const nets = lines.map((line) => {
    if (line.refundQuantity === 0) {
      return 0;
    }

    // The last units of a line take whatever is left, so nothing is lost to rounding.
    return line.refundQuantity === line.remainingQuantity
      ? roundMoney(line.remainingNet)
      : roundMoney((line.remainingNet * line.refundQuantity) / line.remainingQuantity);
  });

  const saleNet = roundMoney(sale.total - sale.vatAmount);
  if (isFullReturn) {
    const last = lines.findLastIndex((line) => line.refundQuantity > 0);
    nets[last] = roundMoney(nets[last] + saleNet - sum(nets));
  }

  const net = Math.min(sum(nets), saleNet);
  const vat = isFullReturn
    ? sale.vatAmount
    : roundMoney(saleNet > 0 ? (sale.vatAmount * net) / saleNet : 0);
  const refund = roundMoney(net + vat);
  const vatLines = allocate(vat, nets);

  const subtotalAfter = roundMoney(sale.subtotal - sum(grossLines));
  const totalAfter = roundMoney(sale.total - refund);
  const vatAfter = roundMoney(sale.vatAmount - vat);
  const discountAfter =
    sale.subtotal > 0 ? roundMoney((sale.discountAmount * subtotalAfter) / sale.subtotal) : 0;

  return {
    lines: lines.map((_, index) => ({
      gross: grossLines[index],
      net: nets[index],
      refund: roundMoney(nets[index] + vatLines[index]),
    })),
    gross: sum(grossLines),
    vat,
    refund,
    saleAfter: {
      subtotal: subtotalAfter,
      discountAmount: discountAfter,
      vatAmount: vatAfter,
      roundingAmount: roundMoney(
        totalAfter - (subtotalAfter - discountAfter + (sale.vatMode === "exclusive" ? vatAfter : 0)),
      ),
      total: totalAfter,
    },
  };
}

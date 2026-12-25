/** Quantities have at most three decimals: a gram of a kilogram or a millilitre of a litre. */
export function roundQuantity(value: number) {
  return Math.round(value * 1000) / 1000;
}

export function hasQuantityPrecision(value: number) {
  return Math.abs(value * 1000 - Math.round(value * 1000)) < 1e-6;
}

const formatter = new Intl.NumberFormat("en-BD", { maximumFractionDigits: 3 });

export function formatQuantity(value: number | string | null | undefined, unit?: string | null) {
  const quantity = Number(value ?? 0);
  const text = formatter.format(Number.isFinite(quantity) ? quantity : 0);
  return unit ? `${text} ${unit}` : text;
}

/** Reads what someone typed for a product. Returns null while it is not a usable quantity. */
export function parseQuantity(text: string, allowFraction: boolean): number | null {
  const value = Number(text);
  if (!text.trim() || !Number.isFinite(value)) return null;
  return allowFraction ? roundQuantity(value) : Math.trunc(value);
}

const FRACTION_UNITS = new Set(
  "kg kgs kilo kilogram g gm gram l lt ltr liter litre ml m meter metre ft feet gaj yard কেজি গ্রাম লিটার মিটার গজ ফুট".split(
    " ",
  ),
);

/** Units that are usually measured, so a new product with one can be sold in parts. */
export const isMeasuredUnit = (unit: string) => FRACTION_UNITS.has(unit.trim().toLowerCase());

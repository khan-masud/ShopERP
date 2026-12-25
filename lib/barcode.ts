/** Bar and space widths of Code 128, by symbol value. The last one is the stop symbol. */
const PATTERNS =
  "212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112".split(
    " ",
  );
const START_B = 104;
const STOP = 106;
const QUIET_ZONE = 10;

/** Code 128 B holds ordinary letters, digits and signs, but not Bangla. */
export function canBeBarcode(value: string) {
  return /^[\x20-\x7e]{1,60}$/.test(value);
}

/** The bars of a Code 128 barcode, measured in units of its thinnest bar. */
export function barcodeBars(value: string) {
  if (!canBeBarcode(value)) {
    throw new Error("This code has letters that a barcode cannot hold");
  }

  const data = Array.from(value, (letter) => letter.charCodeAt(0) - 32);
  const checksum = data.reduce((sum, code, index) => sum + code * (index + 1), START_B) % 103;
  const bars: Array<{ x: number; width: number }> = [];
  let x = QUIET_ZONE;

  for (const symbol of [START_B, ...data, checksum, STOP]) {
    Array.from(PATTERNS[symbol], Number).forEach((width, index) => {
      if (index % 2 === 0) bars.push({ x, width });
      x += width;
    });
  }

  return { bars, width: x + QUIET_ZONE };
}

export function barcodeSvg(value: string) {
  const { bars, width } = barcodeBars(value);
  const rects = bars.map((bar) => `<rect x="${bar.x}" width="${bar.width}" height="40"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} 40" preserveAspectRatio="none" shape-rendering="crispEdges">${rects}</svg>`;
}

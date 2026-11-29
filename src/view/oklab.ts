/**
 * A tiny OKLab / OKLCH converter (Björn Ottosson's matrices), used to check that the folder palette stays
 * perceptually far from the colours that carry meaning. No DOM types, so Node-side tests can import it.
 */

export type OkLab = { L: number; a: number; b: number };
export type OkLch = { L: number; C: number; h: number };

/** Converts a `#rrggbb` colour to OKLab (L from 0 to 1). */
export function hexToOkLab(hex: string): OkLab {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error(`Not a #rrggbb colour: ${hex}`);
  const value = parseInt(hex.slice(1), 16);
  const linear = (channel: number) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const r = linear(value >> 16);
  const g = linear((value >> 8) & 0xff);
  const b = linear(value & 0xff);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return {
    L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

/** Converts a `#rrggbb` colour to OKLCH (hue in degrees). */
export function hexToOkLch(hex: string): OkLch {
  const { L, a, b } = hexToOkLab(hex);
  return { L, C: Math.hypot(a, b), h: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360 };
}

/** ΔE_OK: the Euclidean distance between two colours in OKLab. */
export function okLabDistance(first: string, second: string): number {
  const x = hexToOkLab(first);
  const y = hexToOkLab(second);
  return Math.hypot(x.L - y.L, x.a - y.a, x.b - y.b);
}

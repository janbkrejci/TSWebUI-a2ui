/** WCAG contrast of the colours a skin may use: `#rrggbb` and `oklch(L C H)`. */

/** Linear sRGB, 0 to 1. */
export type Rgb = readonly [number, number, number]

export interface Color {
  readonly rgb: Rgb
  /** OKLCH lightness, 0 to 1. */
  readonly lightness: number
}

const encode = (c: number): number => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)
const decode = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)

/** OKLCH (hue in degrees) to sRGB, clamped to its gamut (Björn Ottosson's OKLab matrices). */
export function oklch(lightness: number, chroma: number, hue: number): Color {
  const a = chroma * Math.cos((hue * Math.PI) / 180)
  const b = chroma * Math.sin((hue * Math.PI) / 180)
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3
  const clamp = (x: number): number => Math.min(1, Math.max(0, x))
  return {
    lightness,
    rgb: [
      clamp(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
      clamp(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
      clamp(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
    ],
  }
}

/** Parses an opaque colour; throws on any other text. */
export function parseColor(value: string): Color {
  const hex = /^#(..)(..)(..)$/.exec(value)
  if (hex !== null) {
    const [r, g, b] = hex.slice(1).map((pair) => decode(Number.parseInt(pair, 16) / 255)) as [
      number,
      number,
      number,
    ]
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
    return { rgb: [r, g, b], lightness: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s }
  }
  const parts = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(value)
  if (parts === null) throw new Error(`not an opaque colour: ${value}`)
  return oklch(Number(parts[1]), Number(parts[2]), Number(parts[3]))
}

/** `top` at `alpha` over `bottom`, mixed in gamma-encoded sRGB as browsers do. */
export function composite(top: Rgb, alpha: number, bottom: Rgb): Rgb {
  const mix = (i: 0 | 1 | 2): number =>
    decode(alpha * encode(top[i]) + (1 - alpha) * encode(bottom[i]))
  return [mix(0), mix(1), mix(2)]
}

const luminance = ([r, g, b]: Rgb): number => 0.2126 * r + 0.7152 * g + 0.0722 * b

/** WCAG contrast ratio, 1 to 21. */
export function contrast(x: Rgb, y: Rgb): number {
  const [lx, ly] = [luminance(x), luminance(y)]
  return (Math.max(lx, ly) + 0.05) / (Math.min(lx, ly) + 0.05)
}

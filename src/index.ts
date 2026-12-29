// Contains parts derived from OpenCV 4.12.0 (Apache License 2.0), changed. See NOTICE and THIRD_PARTY_LICENSES.
import { wasmBase64 } from "./wasm.js";
import { findSheet, flattenLight, measureOnSheet, type Measurement, type MeasureOptions } from "./measure.js";
import { fail, bool, show, source, int, num, options, pts, type ImageLike, type Image, type Point, type Rect } from "./base.js";
export { LensCVError } from "./base.js";
export type { ImageLike, Image, Point, Rect, ErrorCode } from "./base.js";
export type { MeasuredPart, Measurement, MeasureOptions, MeasureWarning, WarningCode } from "./measure.js";

/** 3x3 matrix, row by row: [a,b,c, d,e,f, g,h,i]. */
export type Matrix3 = readonly number[];

export interface Component extends Rect {
  /** Value of this part's pixels in `labels` (1, 2, ...). */
  label: number;
  /** Number of pixels. */
  area: number;
  /** Mean position of the pixels. */
  centroid: Point;
}
export interface Contour {
  /** Centers of the border pixels, in order. The last point connects back to the first. */
  points: Point[];
  /** true: border of a hole. false: outer border of a white area. */
  hole: boolean;
  /** Index (in the returned array) of the contour directly around this one, or -1. */
  parent: number;
}
export interface RotatedRect {
  center: Point;
  /** Long side. */
  length: number;
  /** Short side. */
  breadth: number;
  /** Direction of the long side in degrees, -90 < angle <= 90. Positive = clockwise on screen. */
  angle: number;
  /** The four corners, in order around the rectangle. */
  corners: [Point, Point, Point, Point];
}

interface Exports {
  memory: WebAssembly.Memory;
  __heap_base: WebAssembly.Global;
  gray(...a: number[]): void; blur5(...a: number[]): void; blur(...a: number[]): void;
  median(...a: number[]): void; median3(...a: number[]): void; adaptive(...a: number[]): void; morph(...a: number[]): void;
  resize(...a: number[]): void; canny(...a: number[]): void; warp(...a: number[]): void;
  otsu(...a: number[]): number; label(...a: number[]): number; iso(...a: number[]): number; contours(...a: number[]): number;
  area(...a: number[]): void; differ(...a: number[]): void; color(...a: number[]): void; corr(...a: number[]): number;
}
function invert(fn: string, m: Matrix3): number[] {
  if (!Array.isArray(m) || m.length !== 9 || !m.every(Number.isFinite)) fail("BAD_OPTION", `${fn}: matrix must be 9 finite numbers, row by row.`);
  const [a, b, c, d, e, f, g, h, i] = m as [number, number, number, number, number, number, number, number, number];
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C;
  const scale = Math.abs(a * A) + Math.abs(b * B) + Math.abs(c * C);
  if (!(Math.abs(det) > scale * 1e-14)) fail("SINGULAR_MATRIX", `${fn}: matrix cannot be inverted (it squashes the image to a line or point).`);
  return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d].map(v => v / det);
}

/** Integer weights (sum 256) of a Gaussian. Rounding derived from OpenCV (smooth.dispatch.cpp), changed. */
function gaussianWeights(size: number, sigma: number): Int32Array {
  const fixed: Record<number, number[]> = { 1: [256], 3: [64, 128, 64], 5: [16, 64, 96, 64, 16], 7: [8, 28, 56, 72, 56, 28, 8], 9: [4, 13, 30, 51, 60, 51, 30, 13, 4] };
  if (sigma === 0 && fixed[size]) return Int32Array.from(fixed[size]);
  const s = sigma > 0 ? sigma : size * 0.15 + 0.35, half = (size - 1) / 2, k = new Int32Array(size), v: number[] = [];
  let sum = 1;
  for (let i = 0; i < half; i++) { const x = size - 1 - 2 * i; v.push(Math.exp(-0.125 / (s * s) * x * x)); sum += 2 * v[i]!; }
  let err = 0, used = 0;
  for (let i = 0; i < half; i++) {
    const want = v[i]! / sum * 256 + err, f = Math.floor(want), t = want - f;
    const r = t > 0.5 || (t === 0.5 && f % 2 !== 0) ? f + 1 : f; // round half to even
    err = want - r; k[i] = k[size - 1 - i] = r; used += 2 * r;
  }
  k[half] = 256 - used;
  return k;
}

const MAX_BYTES = 4e9;

export class LensCV {
  readonly #x: Exports;
  readonly #base: number;
  /** @internal use `load()` */
  constructor(x: WebAssembly.Exports) {
    this.#x = x as unknown as Exports;
    this.#base = Number(this.#x.__heap_base.value);
  }

  // Lays out work areas in WASM memory. The same memory is reused by every call, so nothing piles up.
  #run<T>(sizes: number[], f: (at: number[], heap: Uint8Array<ArrayBuffer>, x: Exports) => T): T {
    let end = this.#base;
    const at = sizes.map(n => { const p = end; end += Math.ceil((n + 16) / 16) * 16; return p; });
    const m = this.#x.memory, more = end - m.buffer.byteLength;
    const big = () => fail("OUT_OF_MEMORY", `This image needs about ${Math.ceil(end / 1048576)} MB of working memory, which is not available. Use a smaller image.`);
    if (end > MAX_BYTES) big();
    if (more > 0) try { m.grow(Math.ceil(more / 65536)); } catch { big(); }
    return f(at, new Uint8Array(m.buffer as ArrayBuffer), this.#x);
  }
  #image(h: Uint8Array<ArrayBuffer>, at: number, width: number, height: number, channels: 1 | 4): Image {
    return { width, height, channels, data: new Uint8ClampedArray(h.buffer.slice(at, at + width * height * channels)) };
  }

  /** RGBA to gray (0.299 R + 0.587 G + 0.114 B). Alpha is ignored. A gray image is copied. */
  toGray(image: ImageLike): Image {
    const s = source("toGray", image), n = s.w * s.h;
    if (s.c === 1) return { width: s.w, height: s.h, channels: 1, data: new Uint8ClampedArray(s.d) };
    return this.#run([4 * n, n], ([i, o], h, x) => { h.set(s.d, i); x.gray(i!, o!, n); return this.#image(h, o!, s.w, s.h, 1); });
  }

  /**
   * Change the size. `method: "bilinear"` (default) is for enlarging or small changes.
   * `method: "area"` averages all covered pixels: use it to shrink, above all to less than half, so that fine detail does not turn jagged.
   */
  resize(image: ImageLike, options_: { width: number; height: number; method?: "bilinear" | "area" }): Image {
    const fn = "resize", s = source(fn, image); options(fn, options_ ?? null as never, ["width", "height", "method"]);
    const w = int(fn, "width", options_.width, 1, 65535), h = int(fn, "height", options_.height, 1, 65535), method = options_.method ?? "bilinear";
    if (method !== "bilinear" && method !== "area") fail("BAD_OPTION", `${fn}: method must be "bilinear" or "area", got ${show(method)}.`);
    if (method === "area") {
      if (w > s.w || h > s.h) fail("BAD_OPTION", `${fn}: method "area" only shrinks, but ${s.w} x ${s.h} to ${w} x ${h} enlarges. Use "bilinear".`);
      return this.#run([s.d.length, w * h * s.c, 4 * s.w * s.c + 64], ([i, o, t], H, x) => { H.set(s.d, i); x.area(i!, s.w, s.h, s.c, o!, w, h, t!); return this.#image(H, o!, w, h, s.c); });
    }
    return this.#run([s.d.length, w * h * s.c, 8 * w + 4 * w * s.c], ([i, o, t], H, x) => { H.set(s.d, i); x.resize(i!, s.w, s.h, s.c, o!, w, h, t!); return this.#image(H, o!, w, h, s.c); });
  }

  /** Smooth the image. `size` is the odd window width; `sigma` 0 or omitted picks one from `size`. */
  gaussianBlur(image: ImageLike, o: { size?: number; sigma?: number } = {}): Image {
    const fn = "gaussianBlur", s = source(fn, image); options(fn, o, ["size", "sigma"]);
    const sigma = num(fn, "sigma", o.sigma ?? 0, 0, 40);
    const size = int(fn, "size", o.size ?? (sigma > 0 ? Math.round(sigma * 6 + 1) | 1 : 5), 1, 255, true);
    const k = gaussianWeights(size, sigma), n = s.d.length;
    return this.#run([n, n, 2 * (s.w + size) * s.c + 32, 4 * size], ([i, d, t, q], H, x) => {
      H.set(s.d, i);
      if (size === 5 && sigma === 0) x.blur5(i!, d!, s.w, s.h, s.c, t!);
      else { new Int32Array(H.buffer, q, size).set(k); x.blur(i!, d!, s.w, s.h, s.c, q!, size, t!); }
      return this.#image(H, d!, s.w, s.h, s.c);
    });
  }

  /** Remove specks while keeping edges. `size` is 3 (default) or 5. */
  medianBlur(image: ImageLike, o: { size?: 3 | 5 } = {}): Image {
    const fn = "medianBlur", s = source(fn, image); options(fn, o, ["size"]); const size = int(fn, "size", o.size ?? 3, 3, 5, true), n = s.d.length;
    return this.#run([n, n, size === 3 ? 3 * ((s.w + 2) * s.c + 16) + 32 : (s.w + size) * (s.h + size) * s.c + 32], ([i, d, t], H, x) => { H.set(s.d, i); if (size === 3) x.median3(i!, d!, s.w, s.h, s.c, t!); else x.median(i!, d!, s.w, s.h, s.c, size, t!); return this.#image(H, d!, s.w, s.h, s.c); });
  }

  /**
   * Gray to black-and-white: pixels brighter than `value` become 255, the rest 0.
   * `value: "otsu"` (default) picks the value automatically. The result also has the `value` used and
   * `level`, to pass to `findSubpixelContours` for measuring sizes: with "otsu" the brightness halfway between the typical dark and the typical bright pixel, with your own `value` just above that value.
   */
  threshold(image: ImageLike, o: { value?: number | "otsu"; invert?: boolean } = {}): Image & { value: number; level: number } {
    const fn = "threshold", s = source(fn, image, 1), n = s.w * s.h; options(fn, o, ["value", "invert"]);
    const v = o.value ?? "otsu", inv = bool(fn, "invert", o.invert, false); if (v !== "otsu") num(fn, 'value (or "otsu")', v, -1, 255);
    return this.#run([n, n, 4096], ([i, d, t], H, x) => {
      H.set(s.d, i); const auto = x.otsu(i!, d!, n, t!), value = v === "otsu" ? auto : v, r = this.#image(H, d!, s.w, s.h, 1), on = inv ? 0 : 255;
      if (v !== "otsu") for (let j = 0; j < n; j++) r.data[j] = s.d[j]! > v ? on : 255 - on;
      else if (inv) for (let j = 0; j < n; j++) r.data[j] = 255 - r.data[j]!;
      const hist = new Uint32Array(H.buffer, t, 256), split = Math.floor(value) + 1;
      // The most typical brightness from `from` to `to`: keep the narrowest range holding half of the pixels, again and again. Blurred edges drop out.
      const typical = (from: number, to: number) => {
        let total = 0; for (let j = from; j < to; j++) total += hist[j]!;
        if (!total) return undefined;
        while (to - from > 1) {
          let best = Infinity, bestSum = 0, at = from, sum = 0, j = from; const need = total / 2;
          for (let i = from; i < to; i++) { while (j < to && sum < need) sum += hist[j++]!; if (sum < need) break; if (j - i < best || (j - i === best && sum > bestSum)) { best = j - i; bestSum = sum; at = i; } sum -= hist[i]!; }
          if (best >= to - from) break;
          from = at; to = at + best; total = bestSum;
        }
        return (from + to - 1) / 2;
      };
      const dark = typical(0, split), bright = typical(split, 256);
      return { ...r, value, level: v !== "otsu" || dark === undefined || bright === undefined ? Math.min(255, Math.max(0, value + 0.5)) : (dark + bright) / 2 };
    });
  }

  /** Black-and-white for uneven lighting (`size` must be odd, 3 to 255): a pixel becomes 255 when it is brighter than (mean of its size x size neighborhood - offset). */
  adaptiveThreshold(image: ImageLike, o: { size?: number; offset?: number; invert?: boolean } = {}): Image {
    const fn = "adaptiveThreshold", s = source(fn, image, 1), n = s.w * s.h; options(fn, o, ["size", "offset", "invert"]);
    const size = int(fn, "size", o.size ?? 11, 3, 255, true), off = num(fn, "offset", o.offset ?? 2, -255, 255), inv = bool(fn, "invert", o.invert, false);
    return this.#run([n, n, 4 * (s.w + size), 4 * (s.w + size) + 4], ([i, d, a, b], H, x) => {
      H.set(s.d, i); x.adaptive(i!, d!, s.w, s.h, size, inv ? Math.floor(off) : Math.ceil(off), +inv, a!, b!); return this.#image(H, d!, s.w, s.h, 1);
    });
  }

  /** Grow / shrink bright areas with a rectangle. open = remove small white specks, close = fill small black gaps. `size` must be odd (default 3). */
  morphology(image: ImageLike, o: { operation: "erode" | "dilate" | "open" | "close"; size?: number | { width: number; height: number } }): Image {
    const fn = "morphology", s = source(fn, image), n = s.d.length; options(fn, o ?? null as never, ["operation", "size"]);
    const z = o.size ?? 3, kx = int(fn, "size", typeof z === "object" && z ? z.width : z as number, 1, 1023, true), ky = int(fn, "size", typeof z === "object" && z ? z.height : z as number, 1, 1023, true);
    const table = { erode: [0], dilate: [1], open: [0, 1], close: [1, 0] }, steps = (Object.hasOwn(table, o.operation) ? table[o.operation] : undefined) ?? fail("BAD_OPTION", `${fn}: operation must be "erode", "dilate", "open" or "close", got ${show(o.operation)}.`);
    return this.#run([n, n, (s.w + kx) * s.c + 32, (s.h + ky) * s.w * s.c + 32], ([i, d, t, b], H, x) => {
      H.set(s.d, i); let from = i!; for (const dil of steps as number[]) { x.morph(from, d!, s.w, s.h, s.c, kx, ky, dil, t!, b!); from = d!; }
      return this.#image(H, d!, s.w, s.h, s.c);
    });
  }

  /** Thin edge lines (255 on 0). Changes stronger than `high` start a line; `low` or more continue it. */
  canny(image: ImageLike, o: { low: number; high: number }): Image {
    const fn = "canny", s = source(fn, image, 1), { w, h } = s, n = w * h; options(fn, o ?? null as never, ["low", "high"]);
    let lo = num(fn, "low", o.low, 0, 32766), hi = num(fn, "high", o.high, 0, 32766); if (lo > hi) fail("BAD_OPTION", `${fn}: low (${lo}) must not be greater than high (${hi}).`);
    return this.#run([n, n, 14 * (w + 18) + 32, (w + 2) * (h + 2), 4 * n], ([i, d, k, m, t], H, x) => { H.set(s.d, i); x.canny(i!, d!, w, h, Math.floor(lo), Math.floor(hi), k!, m!, t!); return this.#image(H, d!, w, h, 1); });
  }

  /** Find and count connected non-zero areas (diagonal neighbors count as connected). `labels` tells which part each pixel belongs to (0 = background). */
  components(image: ImageLike): { components: Component[]; labels: Int32Array<ArrayBuffer> } {
    const s = source("components", image, 1), { w, h } = s, n = w * h, runs = ((w + 1) >> 1) * h, max = ((w + 1) >> 1) * ((h + 1) >> 1) + 1;
    return this.#run([n, 4 * n, 12 * runs, 4 * h + 4, 4 * max, 56 * max], ([i, l, r, q, p, t], H, x) => {
      H.set(s.d, i); const k = x.label(i!, w, h, l!, r!, q!, p!, t!), v = new Float64Array(H.buffer, t, 7 * k), components: Component[] = [];
      for (let j = 1; j < k; j++) { const o = 7 * j; components.push({ label: j, x: v[o]!, y: v[o + 1]!, width: v[o + 2]!, height: v[o + 3]!, area: v[o + 4]!, centroid: { x: v[o + 5]!, y: v[o + 6]! } }); }
      return { components, labels: new Int32Array(H.buffer.slice(l!, l! + 4 * n)) };
    });
  }

  /**
   * Outlines of non-zero areas and of the holes in them.
   * `mode: "external"` (default) returns only the outermost outlines, "all" also holes and what is inside them.
   * `simplify` (default true) drops points in the middle of straight runs.
   */
  findContours(image: ImageLike, o: { mode?: "external" | "all"; simplify?: boolean } = {}): Contour[] {
    const fn = "findContours", s = source(fn, image, 1), { w, h } = s, n = w * h; options(fn, o, ["mode", "simplify"]);
    const mode = o.mode ?? "external"; if (mode !== "external" && mode !== "all") fail("BAD_OPTION", `${fn}: mode must be "external" or "all", got ${show(mode)}.`);
    const simplify = bool(fn, "simplify", o.simplify, true);
    return this.#run([n, 4 * (w + 2) * (h + 2), 4 * n + 32, 256], ([i, l, t, out], H, x) => {
      H.set(s.d, i); const len = x.contours(i!, w, h, +simplify, l!, t!, out!);
      if (len < 0) fail("OUT_OF_MEMORY", `${fn}: the outlines do not fit in memory. Use a smaller or cleaner image.`);
      const v = new Int32Array(x.memory.buffer, out, len), all: Contour[] = [];
      for (let p = 0; p < len;) {
        const count = v[p]!, hole = !!v[p + 1], parent = v[p + 2]!; p += 3;
        if (mode === "all" || parent < 0) { const points: Point[] = new Array(count); for (let j = 0; j < count; j++) points[j] = { x: v[p + 2 * j]!, y: v[p + 2 * j + 1]! }; all.push({ points, hole, parent }); }
        p += 2 * count;
      }
      return all;
    });
  }

  /**
   * Outlines at an exact brightness, placed between pixels (sub-pixel). Use this for measuring sizes: no rounding to whole pixels, so `minAreaRect` and `measureContour` give true sizes in pixels.
   * `level` is the brightness of the border, normally `threshold(image).level`. Blur a noisy image first. Outside the image counts as 0.
   */
  findSubpixelContours(image: ImageLike, o: { level: number }): { points: Point[]; hole: boolean }[] {
    const fn = "findSubpixelContours", s = source(fn, image, 1), { w, h } = s; options(fn, o ?? null as never, ["level"]);
    const level = num(fn, "level", o.level, 0, 255);
    return this.#run([w * h, 8 * (w + 2) * (h + 2), 256], ([i, t, out], H, x) => {
      H.set(s.d, i); const len = x.iso(i!, w, h, level, t!, out!); if (len < 0) fail("OUT_OF_MEMORY", `${fn}: the outlines do not fit in memory. Use a smaller or cleaner image.`);
      const v = new Int32Array(x.memory.buffer, out, len), f = new Float32Array(x.memory.buffer, out, len), all: { points: Point[]; hole: boolean }[] = [];
      for (let p = 0; p < len;) { const count = v[p]!, hole = !!v[p + 1]; p += 2; const points: Point[] = new Array(count); for (let j = 0; j < count; j++) points[j] = { x: f[p + 2 * j]!, y: f[p + 2 * j + 1]! }; all.push({ points, hole }); p += 2 * count; }
      return all;
    });
  }

  /** Move pixels by a 3x3 matrix that maps input positions to output positions. Areas outside the input become 0. */
  warpPerspective(image: ImageLike, o: { matrix: Matrix3; width: number; height: number }): Image {
    const fn = "warpPerspective", s = source(fn, image); options(fn, o ?? null as never, ["matrix", "width", "height"]);
    const w = int(fn, "width", o.width, 1, 65535), h = int(fn, "height", o.height, 1, 65535), m = invert(fn, o.matrix);
    return this.#run([s.d.length, w * h * s.c, 72], ([i, d, t], H, x) => { H.set(s.d, i); new Float64Array(H.buffer, t, 9).set(m); x.warp(i!, s.w, s.h, s.c, d!, w, h, t!); return this.#image(H, d!, w, h, s.c); });
  }

  /**
   * Even out the light on a photo of dark things on bright paper: the paper becomes 200 everywhere and the things keep their relative darkness. Use it before `threshold`.
   * `size`: pixels, a bit more than the short side of the largest thing (default 40% of the shorter image side). Best with only the paper in the image. A whole photo works too while the sheet fills about half of it or more; a stretch of table wider than `size` becomes as bright as paper.
   * `darkest` / `brightest` tell how bright the paper was. Below 45, or a ratio under 0.28, results are not reliable.
   */
  flattenLight(image: ImageLike, o: { size?: number } = {}): Image & { darkest: number; brightest: number } { return flattenLight(this, image, o); }

  /**
   * Find a sheet of paper on a darker background, also when the light is uneven. Returns its corners (top-left, top-right, bottom-right, bottom-left) with sub-pixel precision, or null.
   * `aspect` (width / height of the paper, either way round) helps to pick the right shape. The returned `aspect` is the estimated real one, `flatness` how far the edges are from straight, as a fraction of their length, and `cut` is true when the edges seem to go on past the corners, as when a shadow hides part of the sheet.
   */
  findSheet(image: ImageLike, o: { aspect?: number } = {}): { corners: [Point, Point, Point, Point]; aspect: number; flatness: number; cut: boolean; bow: number } | null { return findSheet(this, image, o); }

  /**
   * Measure dark, flat things lying on a sheet of paper of known size, from one photo taken at an angle. All sizes are in the unit of `sheet`.
   * Corrects perspective and uneven light. When it cannot be sure, it says so in `warnings` and `reliable` is false. Always check that.
   * It cannot notice: a wrong paper of the same proportions (A3, A4, A5 and B5 are alike), a sharp shadow almost as dark as the part, a shiny rim almost as bright as the paper,
   * things less than about 10% darker than the paper, and thickness (tall things look larger from the side). Use the whole photo, not a cropped one.
   * `minArea`: smaller things are ignored (default about 10 mm2 on A4).
   */
  measureOnSheet(image: ImageLike, o: MeasureOptions): Measurement { return measureOnSheet(this, image, o); }

  /**
   * How different two images of the same size are, pixel by pixel: 0 = same, 255 = black against white. For RGBA the largest of the R, G, B differences; alpha is ignored.
   * `tolerance: n` (default 0) forgives shifts of up to n pixels, so that a slightly moved photo or differently smoothed text does not light up along every edge.
   */
  difference(a: ImageLike, b: ImageLike, o: { tolerance?: number } = {}): Image {
    const fn = "difference", s = source(fn, a), z = source(fn, b), n = s.w * s.h, m = s.d.length; options(fn, o, ["tolerance"]); const r = int(fn, "tolerance", o.tolerance ?? 0, 0, 50), k = 2 * r + 1;
    if (s.w !== z.w || s.h !== z.h || s.c !== z.c) fail("BAD_IMAGE", `${fn}: both images must have the same size and channels, got ${s.w} x ${s.h} x ${s.c} and ${z.w} x ${z.h} x ${z.c}.`);
    return this.#run([m, m, n, r ? m : 0, r ? m : 0, r ? (s.w + k) * s.c + 32 : 0, r ? (s.h + k) * s.w * s.c + 32 : 0], ([i, j, d, lo, hi, t, u], H, x) => {
      H.set(s.d, i); H.set(z.d, j); H.fill(0, d, d! + n);
      if (!r) x.differ(i!, j!, j!, d!, n, s.c);
      else for (const [p, q] of [[i, j], [j, i]] as [number, number][]) { x.morph(q, lo!, s.w, s.h, s.c, k, k, 0, t!, u!); x.morph(q, hi!, s.w, s.h, s.c, k, k, 1, t!, u!); x.differ(p, lo!, hi!, d!, n, s.c); }
      return this.#image(H, d!, s.w, s.h, 1);
    });
  }

  /**
   * Find a color: pixels inside all ranges become 255, the rest 0. Ranges are [from, to], ends included.
   * `hue` in degrees (0 red, 60 yellow, 120 green, 180 cyan, 240 blue, 300 magenta); [340, 20] goes through 0 and finds reds. `saturation` 0 (gray) to 1 (pure), `value` 0 (black) to 1 (bright).
   * Grays and near-black have no reliable hue, so with `hue` given, saturation defaults to [0.25, 1] and value to [0.2, 1]; otherwise both default to [0, 1].
   */
  colorMask(image: ImageLike, o: { hue?: readonly [number, number]; saturation?: readonly [number, number]; value?: readonly [number, number] }): Image {
    const fn = "colorMask", s = source(fn, image, 4), n = s.w * s.h; options(fn, o ?? null as never, ["hue", "saturation", "value"]);
    const pair = (name: string, v: readonly [number, number] | undefined, d: readonly [number, number], max: number, wrap = false) => {
      const r = v ?? d; if (!Array.isArray(r) || r.length !== 2) fail("BAD_OPTION", `${fn}: ${name} must be [from, to], got ${show(r)}.`);
      num(fn, `${name}[0]`, r[0], 0, max); num(fn, `${name}[1]`, r[1], 0, max); if (!wrap && r[0] > r[1]) fail("BAD_OPTION", `${fn}: ${name} [from, to] must go from small to large, got ${show(r)}.`); return r;
    };
    if (!o.hue && !o.saturation && !o.value) fail("BAD_OPTION", `${fn}: give at least one of hue, saturation, value.`);
    const h = pair("hue", o.hue, [0, 360], 360, true), a = pair("saturation", o.saturation, o.hue ? [0.25, 1] : [0, 1], 1), v = pair("value", o.value, o.hue ? [0.2, 1] : [0, 1], 1);
    return this.#run([4 * n, n], ([i, d], H, x) => { H.set(s.d, i); x.color(i!, d!, n, h[0] % 360, h[1] === 360 && h[0] ? 0 : h[1], ...a, ...v); return this.#image(H, d!, s.w, s.h, 1); });
  }

  /**
   * How well `template` matches at every position: 1 = same pattern, 0 = unrelated, -1 = inverted. Brightness and contrast changes do not matter.
   * `data[y * width + x]` is the score with the template's top-left corner at (x, y). RGBA compares R, G and B; alpha is ignored. Most callers want `findTemplate`.
   */
  matchTemplate(image: ImageLike, template: ImageLike): { width: number; height: number; data: Float32Array<ArrayBuffer> } { return this.#match("matchTemplate", image, template); }
  #match(fn: string, image: ImageLike, template: ImageLike) {
    const s = source(fn, image), t = source(`${fn} (template)`, template); if (s.c !== t.c) fail("BAD_CHANNELS", `${fn}: image and template must both be gray or both RGBA.`);
    if (t.w > s.w || t.h > s.h) fail("BAD_IMAGE", `${fn}: the template (${t.w} x ${t.h}) is larger than the image (${s.w} x ${s.h}).`);
    // Pick the FFT block size with the least work.
    const W = s.w - t.w + 1, H_ = s.h - t.h + 1, C = s.c === 1 ? 1 : 3; let nx = 0, ny = 0, best = Infinity;
    const sizes = (k: number, all: number) => { const r: number[] = []; for (let n = 16; ; n *= 2) { if (n >= k) r.push(n); if (n >= all) return r; } };
    for (const a of sizes(t.w, s.w)) for (const b of sizes(t.h, s.h)) { const n = a * b, c = Math.ceil(Math.ceil(W / (a - t.w + 1)) * Math.ceil(H_ / (b - t.h + 1)) / 2) * n * (Math.log2(n) + 4) * (n > 131072 ? 1.5 : 1); if (c < best) { best = c; nx = a; ny = b; } }
    const table = (n: number) => { const r = new Float32Array(2 * n); for (let i = 0; i < n; i++) { r[2 * i] = Math.cos(2 * Math.PI * i / n); r[2 * i + 1] = -Math.sin(2 * Math.PI * i / n); } return r; };
    return this.#run([s.d.length, t.d.length, 4 * W * H_, 8 * nx, 8 * ny, 4 * nx * ny * (2 * C + 6), 64 * Math.max(nx, ny), 24 * C * (s.w + 1)], ([i, j, o, wx, wy, k, q, c], H, x) => {
      H.set(s.d, i); H.set(t.d, j); new Float32Array(H.buffer, wx, 2 * nx).set(table(nx)); new Float32Array(H.buffer, wy, 2 * ny).set(table(ny));
      if (!x.corr(i!, s.w, s.h, j!, t.w, t.h, s.c, o!, nx, ny, wx!, wy!, k!, q!, c!)) fail("BAD_IMAGE", `${fn}: the template is one flat color, so there is no pattern to look for. Include some of its surroundings.`);
      return { width: W, height: H_, data: new Float32Array(H.buffer.slice(o!, o! + 4 * W * H_)) };
    });
  }

  /**
   * Find every place that looks like `template`, best match first. Works when brightness differs, but size and direction must be the same (for templates up to about 64 pixels, 3% or 2 degrees off is usually fine; larger or finer ones allow less).
   * `minScore` (default 0.9): lower finds more, higher is stricter. `max` limits how many are returned. Two results never overlap by more than half in both directions.
   */
  findTemplate(image: ImageLike, template: ImageLike, o: { minScore?: number; max?: number } = {}): (Rect & { score: number })[] {
    const fn = "findTemplate"; options(fn, o, ["minScore", "max"]); const min = num(fn, "minScore", o.minScore ?? 0.9, 0.1, 1), max = int(fn, "max", o.max ?? 10000, 1, 1e6);
    const { width: W, height: H, data: d } = this.#match(fn, image, template), tw = template.width, th = template.height, near: { x: number; y: number; s: number }[] = [];
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
      const s = d[i]!; if (s < min) continue;
      if ((x && d[i - 1]! > s) || (x < W - 1 && d[i + 1]! > s) || (y && d[i - W]! > s) || (y < H - 1 && d[i + W]! > s)) continue;
      near.push({ x, y, s });
    }
    near.sort((a, b) => b.s - a.s || a.y - b.y || a.x - b.x);
    const taken = new Map<string, { x: number; y: number }[]>(), gx = Math.max(1, tw / 2), gy = Math.max(1, th / 2), out: (Rect & { score: number })[] = [];
    for (const p of near) {
      const cx = Math.floor(p.x / gx), cy = Math.floor(p.y / gy); let ok = true;
      for (let a = -1; a < 2 && ok; a++) for (let b = -1; b < 2 && ok; b++) ok = !(taken.get(`${cx + a},${cy + b}`) ?? []).some(q => Math.abs(q.x - p.x) < gx && Math.abs(q.y - p.y) < gy);
      if (!ok) continue;
      const key = `${cx},${cy}`; taken.set(key, [...(taken.get(key) ?? []), p]); out.push({ x: p.x, y: p.y, width: tw, height: th, score: p.s }); if (out.length >= max) break;
    }
    return out;
  }
}

/** Get the library ready. Works in browsers, workers and Node; needs no extra files. */
export async function load(): Promise<LensCV> {
  const bin = atob(wasmBase64), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new LensCV((await WebAssembly.instantiate(bytes)).instance.exports);
}

/** Make an RGBA `ImageData` for `context.putImageData(...)`. Browser only. */
export function toImageData(image: ImageLike): ImageData {
  const s = source("toImageData", image), r = new ImageData(s.w, s.h);
  if (s.c === 4) r.data.set(s.d); else for (let i = 0, j = 0; i < s.d.length; i++, j += 4) { r.data[j] = r.data[j + 1] = r.data[j + 2] = s.d[i]!; r.data[j + 3] = 255; }
  return r;
}

/**
 * Area, perimeter, center of area and bounding box of a closed outline. Everything is measured between the points themselves:
 * a white square of 10 x 10 pixels is 9 x 9 with `findContours` (centers of the border pixels) and 10 x 10 with `findSubpixelContours`.
 */
export function measureContour(points: readonly Point[]): { area: number; perimeter: number; centroid: Point; bounds: Rect } {
  pts("measureContour", points, 1);
  const o = points[0]!; let a = 0, p = 0, mx = 0, my = 0, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, q = points[points.length - 1]!;
  for (const c of points) {
    const k = (q.x - o.x) * (c.y - o.y) - (c.x - o.x) * (q.y - o.y);
    a += k; mx += k * (q.x + c.x - 2 * o.x); my += k * (q.y + c.y - 2 * o.y); p += Math.hypot(c.x - q.x, c.y - q.y);
    x0 = Math.min(x0, c.x); y0 = Math.min(y0, c.y); x1 = Math.max(x1, c.x); y1 = Math.max(y1, c.y); q = c;
  }
  const centroid = Math.abs(a) > 1e-9 ? { x: o.x + mx / (3 * a), y: o.y + my / (3 * a) } : { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
  return { area: Math.abs(a) / 2, perimeter: p, centroid, bounds: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } };
}

/** Fewer points for a closed outline, at most `tolerance` pixels away from it (Douglas-Peucker). A sheet of paper gives 4 points. */
export function approxPolygon(points: readonly Point[], o: { tolerance: number }): Point[] {
  const fn = "approxPolygon"; pts(fn, points, 1); options(fn, o ?? null as never, ["tolerance"]); const eps = num(fn, "tolerance", o.tolerance, 0) ** 2, n = points.length, P = (i: number) => points[i % n]!;
  // Derived from OpenCV (approx.cpp, approxPolyDP_), changed.
  // Two far-apart starting points, found by jumping to the farthest point three times.
  let start = 0, far = 0, max = 0;
  for (let k = 0; k < 3; k++) { start = (start + far) % n; max = 0; let f = far; for (let j = 1; j < n; j++) { const d = (P(start + j).x - P(start).x) ** 2 + (P(start + j).y - P(start).y) ** 2; if (d > max) { max = d; f = j; } } far = f; }
  if (max <= eps) return [{ ...P(start) }];
  const keep: Point[] = [], todo: [number, number][] = [[start + far, start + n], [start, start + far]];
  while (todo.length) {
    const [a, b] = todo.pop()!, A = P(a), B = P(b), dx = B.x - A.x, dy = B.y - A.y; let m = 0, at = 0;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((P(i).y - A.y) * dx - (P(i).x - A.x) * dy); if (d > m) { m = d; at = i; } }
    if (m * m <= eps * (dx * dx + dy * dy)) keep.push(A); else todo.push([at, b], [a, at]);
  }
  // Drop leftover points that lie almost on a straight line between their neighbors.
  let count = keep.length, pos = count - 1, w: number, N = count; const next = () => { const v = keep[pos]!; pos = (pos + 1) % N; return v; };
  let s = next(); w = pos; let p = next();
  for (let i = 0; i < N && count > 2; i++) {
    const e = next(), dx = e.x - s.x, dy = e.y - s.y, d = Math.abs((p.x - s.x) * dy - (p.y - s.y) * dx), dot = (p.x - s.x) * (e.x - p.x) + (p.y - s.y) * (e.y - p.y);
    if (d * d <= 0.5 * eps * (dx * dx + dy * dy) && dx !== 0 && dy !== 0 && dot >= 0) { count--; keep[w] = s = e; w = (w + 1) % N; p = next(); i++; continue; }
    keep[w] = s = p; w = (w + 1) % N; p = e;
  }
  return keep.slice(0, count).map(q => ({ x: q.x, y: q.y }));
}

/** Smallest rectangle (any angle) around the points. Measured between the points themselves: exact for `findSubpixelContours`; with `findContours` areas come out one pixel short and holes one pixel long. */
export function minAreaRect(points: readonly Point[]): RotatedRect {
  pts("minAreaRect", points, 1);
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y), half = (q: Point[]) => { const r: Point[] = []; for (const c of q) { while (r.length > 1 && (r[r.length - 1]!.x - r[r.length - 2]!.x) * (c.y - r[r.length - 2]!.y) - (r[r.length - 1]!.y - r[r.length - 2]!.y) * (c.x - r[r.length - 2]!.x) <= 0) r.pop(); r.push(c); } r.pop(); return r; };
  let hull = [...half(p), ...half(p.reverse())]; if (!hull.length) hull = [p[0]!];
  const n = hull.length; let best = Infinity, r = { ux: 1, uy: 0, a0: hull[0]!.x, a1: hull[0]!.x, b0: hull[0]!.y, b1: hull[0]!.y };
  // Rotating calipers: as the edge turns, the farthest points only move forward around the hull.
  let right = 1, up = 1, left = 1;
  for (let i = 0; i < n && n > 1; i++) {
    const A = hull[i]!, B = hull[(i + 1) % n]!, l = Math.hypot(B.x - A.x, B.y - A.y); if (!l) continue; const ux = (B.x - A.x) / l, uy = (B.y - A.y) / l;
    const along = (j: number) => { const q = hull[j % n]!; return (q.x - A.x) * ux + (q.y - A.y) * uy; }, away = (j: number) => { const q = hull[j % n]!; return (q.y - A.y) * ux - (q.x - A.x) * uy; };
    right = Math.max(right, i + 1); while (right < i + n && along(right + 1) >= along(right)) right++;
    up = Math.max(up, right); while (up < i + n && away(up + 1) >= away(up)) up++;
    left = Math.max(left, up); while (left < i + n && along(left + 1) <= along(left)) left++;
    const a0 = Math.min(0, along(left)), a1 = Math.max(l, along(right)), b1 = Math.max(0, away(up)), area = (a1 - a0) * b1;
    if (area < best) { best = area; const a = A.x * ux + A.y * uy, b = A.y * ux - A.x * uy; r = { ux, uy, a0: a + a0, a1: a + a1, b0: b, b1: b + b1 }; }
  }
  const { ux, uy, a0, a1, b0, b1 } = r, at = (a: number, b: number): Point => ({ x: a * ux - b * uy, y: a * uy + b * ux });
  const long = a1 - a0 >= b1 - b0; let angle = Math.atan2(long ? uy : ux, long ? ux : -uy) * 180 / Math.PI; if (angle > 90) angle -= 180; if (angle <= -90) angle += 180;
  return { center: at((a0 + a1) / 2, (b0 + b1) / 2), length: Math.max(a1 - a0, b1 - b0), breadth: Math.min(a1 - a0, b1 - b0), angle: angle + 0, corners: [at(a0, b0), at(a1, b0), at(a1, b1), at(a0, b1)] };
}

/** Put the 4 corners of a sheet in the order top-left, top-right, bottom-right, bottom-left (as seen in the image). */
export function orderCorners(points: readonly Point[]): [Point, Point, Point, Point] {
  pts("orderCorners", points, 4, true);
  const cx = points.reduce((a, p) => a + p.x, 0) / 4, cy = points.reduce((a, p) => a + p.y, 0) / 4;
  // Screen y points down, so increasing angle goes clockwise. Start at the corner nearest the top-left.
  const r = [...points].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
  let s = 0; for (let i = 1; i < 4; i++) if (r[i]!.x + r[i]!.y < r[s]!.x + r[s]!.y) s = i;
  return [0, 1, 2, 3].map(i => ({ x: r[(s + i) % 4]!.x, y: r[(s + i) % 4]!.y })) as [Point, Point, Point, Point];
}

/** Matrix that moves the 4 points `from` onto the 4 points `to`, for `warpPerspective` and `transformPoints`. Same order in both lists. */
export function perspectiveTransform(from: readonly Point[], to: readonly Point[]): number[] {
  const fn = "perspectiveTransform"; pts(fn, from, 4, true); pts(fn, to, 4, true);
  const M = from.flatMap((p, i) => { const q = to[i]!; return [[p.x, p.y, 1, 0, 0, 0, -p.x * q.x, -p.y * q.x, q.x], [0, 0, 0, p.x, p.y, 1, -p.x * q.y, -p.y * q.y, q.y]]; });
  const bad = (l: readonly Point[]) => [0, 1, 2, 3].some(i => { const [a, b, c] = [0, 1, 2, 3].filter(j => j !== i).map(j => l[j]!) as [Point, Point, Point]; const u = (b.x - a.x) * (c.y - a.y), v = (b.y - a.y) * (c.x - a.x); return Math.abs(u - v) <= 1e-9 * (Math.abs(u) + Math.abs(v)); });
  if (bad(from) || bad(to)) fail("SINGULAR_MATRIX", `${fn}: three of the four points are on one line (or two are equal), so no transform exists.`);
  for (let c = 0; c < 8; c++) {
    let b = c; for (let r = c + 1; r < 8; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[b]![c]!)) b = r; [M[c], M[b]] = [M[b]!, M[c]!];
    for (let r = 0; r < 8; r++) if (r !== c) { const f = M[r]![c]! / M[c]![c]!; if (f) for (let k = c; k < 9; k++) M[r]![k]! -= f * M[c]![k]!; }
  }
  return [...M.map((r, i) => r[8]! / r[i]!), 1];
}

/** Apply a 3x3 matrix to points. */
export function transformPoints(points: readonly Point[], matrix: Matrix3): Point[] {
  const fn = "transformPoints"; pts(fn, points, 0); invert(fn, matrix); const m = matrix as number[];
  return points.map(({ x, y }, i) => {
    const parts = [m[6]! * x, m[7]! * y, m[8]!] as const, w = parts[0] + parts[1] + parts[2], far = Math.abs(w) <= 1e-14 * (Math.abs(parts[0]) + Math.abs(parts[1]) + Math.abs(parts[2]));
    const r = { x: (m[0]! * x + m[1]! * y + m[2]!) / w, y: (m[3]! * x + m[4]! * y + m[5]!) / w };
    return !far && Number.isFinite(r.x) && Number.isFinite(r.y) ? r : fail("BAD_POINTS", `${fn}: point ${i} (${x}, ${y}) has no position after this transform (it lies on the horizon).`);
  });
}

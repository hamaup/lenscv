import type { Image, LensCV, ImageLike, Point, Rect } from "./index.js";
import { approxPolygon, measureContour, minAreaRect, orderCorners, perspectiveTransform, transformPoints } from "./index.js";
import { fail, num, options, show, source } from "./base.js";
import { paleThings } from "./pale.js";

export type WarningCode =
  | "SHEET_NOT_FOUND" | "SHEET_SHAPE" | "SHEET_NOT_FLAT" | "TOO_DARK" | "TOO_BRIGHT" | "LOW_RESOLUTION" | "LIGHT_TOO_UNEVEN" | "PARTS_UNCLEAR" | "SIZE_UNCERTAIN" | "PART_AT_EDGE" | "RULER_NOT_FOUND" | "RULER_UNCLEAR";
export interface MeasureWarning {
  code: WarningCode;
  /** What is wrong and what to do about it. */
  message: string;
  /** Index in `parts`, when the warning is about one part. */
  part?: number;
}
export interface MeasuredPart {
  /** Long and short side of the smallest rectangle around the part, in the unit of `sheet`. */
  length: number;
  breadth: number;
  /** Holes are not subtracted: the area inside the outer outline, and the length of that outline. */
  area: number;
  perimeter: number;
  /** Direction of the long side on the sheet in degrees, -90 < angle <= 90. */
  angle: number;
  /** Position on the sheet, from its top-left corner. */
  center: Point;
  /** How much length and breadth could be off because the edge is soft or shaded. Not a guarantee. */
  uncertainty: number;
  /** Corners of the rectangle and the outline, in pixels of the image you passed in, for drawing on top of it. */
  corners: Point[];
  outline: Point[];
}
export interface Measurement {
  parts: MeasuredPart[];
  /** Corners of the sheet in the image, clockwise. null when no sheet was found. */
  sheet: Point[] | null;
  /** Problems that may make the numbers wrong. Show them to the user. */
  warnings: MeasureWarning[];
  /** true when there are no warnings. Do not use the sizes without checking when this is false. */
  reliable: boolean;
  /** With `ruler`: index in `parts` of the card, or null when it was not found and nothing was corrected. */
  ruler?: number | null;
}

const UNCLEAR = "There may be a pale thing, a pale area on a thing, or a hard shadow. These cannot be told apart. Remove shadows, and measure things of clearly different darkness one kind at a time.";
const LONG = 200;
/** Where to draw the border, from 0 (as dark as the part) to 1 (paper): pale side, middle, dark side, core. */
const LEVELS = [0.7, 0.5, 0.33, 0.25];
/** Fill the unknown cells (weight 0) smoothly from the known ones: average down to 1 x 1, then fill back up. */
function fillGaps(v: Float32Array, w: Float32Array, W: number, H: number): void {
  if (W === 1 && H === 1) return;
  const a = (W + 1) >> 1, b = (H + 1) >> 1, V = new Float32Array(a * b), Q = new Float32Array(a * b);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x, j = (y >> 1) * a + (x >> 1); V[j]! += v[i]! * w[i]!; Q[j]! += w[i]!; }
  for (let j = 0; j < a * b; j++) if (Q[j]) { V[j]! /= Q[j]!; Q[j] = Math.min(1, Q[j]!); }
  fillGaps(V, Q, a, b);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (w[i]! < 1) v[i] = w[i]! * v[i]! + (1 - w[i]!) * sample(V, a, b, (x - 0.5) / 2, (y - 0.5) / 2); }
}
function sample(v: ArrayLike<number>, W: number, H: number, x: number, y: number): number {
  x = Math.max(0, Math.min(W - 1, x)); y = Math.max(0, Math.min(H - 1, y));
  const i = Math.min(W - 1, Math.floor(x)), j = Math.min(H - 1, Math.floor(y)), i1 = Math.min(W - 1, i + 1), j1 = Math.min(H - 1, j + 1), p = x - i, q = y - j;
  return (v[j * W + i]! * (1 - p) + v[j * W + i1]! * p) * (1 - q) + (v[j1 * W + i]! * (1 - p) + v[j1 * W + i1]! * p) * q;
}

export const WHITE = 200;
export function flattenLight(cv: LensCV, image: ImageLike, o: { size?: number } = {}, same = 0.85): Image & { darkest: number; brightest: number } {
  const fn = "flattenLight", s = source(fn, image, 1), { w, h } = s; options(fn, o, ["size"]);
  const size = o.size === undefined ? 0.4 * Math.min(w, h) : num(fn, "size", o.size, 1), k = Math.max(1, Math.max(w, h) / LONG), W = Math.max(1, Math.round(w / k)), H = Math.max(1, Math.round(h / k));
  const small = W === w && H === h ? image : cv.resize(image, { width: W, height: H, method: "area" }), g = small.data, n = W * H;
  const odd = Math.min(1023, Math.max(3, Math.ceil(size / k) | 1));
  let guess: ArrayLike<number> = cv.morphology({ width: W, height: H, channels: 1, data: g }, { operation: "close", size: odd }).data;
  const bg = new Float32Array(n), known = new Float32Array(n);
  for (let round = 0; round < 2; round++) {
    // Paper = cells about as bright as the guess. Cells next to anything darker are left out: they may be half covered.
    const paper = cv.morphology({ width: W, height: H, channels: 1, data: Uint8Array.from(g, (v, i) => v >= same * guess[i]! ? 255 : 0) }, { operation: "erode" }).data;
    let any = 0; for (let i = 0; i < n; i++) { known[i] = paper[i] ? 1 : 0; bg[i] = g[i]!; any += known[i]!; }
    if (!any) for (let i = 0; i < n; i++) { known[i] = 1; bg[i] = guess[i]!; }
    fillGaps(bg, known, W, H);
    const t = bg.slice(); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let a = 0, c = 0; for (let j = Math.max(0, y - 1); j <= Math.min(H - 1, y + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(W - 1, x + 1); i++) { a += t[j * W + i]!; c++; } bg[y * W + x] = a / c; }
    guess = bg;
  }
  const data = new Uint8ClampedArray(w * h), fx = W / w, fy = H / h, at = new Int32Array(w), fr = new Float32Array(w), row = new Float32Array(W + 1);
  for (let x = 0; x < w; x++) { const p = Math.max(0, Math.min(W - 1, (x + 0.5) * fx - 0.5)); at[x] = Math.floor(p); fr[x] = p - at[x]!; }
  for (let y = 0; y < h; y++) {
    const p = Math.max(0, Math.min(H - 1, (y + 0.5) * fy - 0.5)), j = Math.floor(p), q = p - j, a = j * W, b = Math.min(H - 1, j + 1) * W;
    for (let x = 0; x < W; x++) row[x] = bg[a + x]! * (1 - q) + bg[b + x]! * q; row[W] = row[W - 1]!;
    for (let x = 0, i = y * w; x < w; x++, i++) { const l = at[x]!, v = row[l]! + (row[l + 1]! - row[l]!) * fr[x]!; data[i] = s.d[i]! * WHITE / (v < 1 ? 1 : v); }
  }
  const sorted = bg.slice().sort();
  return { width: w, height: h, channels: 1, data, darkest: sorted[Math.floor(n * 0.02)]!, brightest: sorted[Math.floor(n * 0.98)]! };
}

/** How far an aspect is from the wanted one, either way round, as a logarithm. */
const miss = (r: number, want: number) => Math.min(Math.abs(Math.log(r / want)), Math.abs(Math.log(r * want)));
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
const median = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1]!;
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Width / height of the real rectangle whose corners appear at `c`, for an uncropped photo (the camera axis goes through the middle of the image). */
function trueAspect(c: Point[], w: number, h: number): number {
  const [a, b, e, d] = c.map(p => [p.x - w / 2, p.y - h / 2, 1]) as [number[], number[], number[], number[]]; // a TL, b TR, e BR, d BL
  const det = (p: number[], q: number[], r: number[]) => p[0]! * (q[1]! * r[2]! - q[2]! * r[1]!) - p[1]! * (q[0]! * r[2]! - q[2]! * r[0]!) + p[2]! * (q[0]! * r[1]! - q[1]! * r[0]!);
  const k = det(a, e, d) / det(b, e, d), l = det(a, e, b) / det(d, e, b), n = b.map((v, i) => k * v - a[i]!), m = d.map((v, i) => l * v - a[i]!), L = Math.max(w, h);
  let f2 = -(n[0]! * m[0]! + n[1]! * m[1]!) / (n[2]! * m[2]!); if (!(f2 > (0.55 * L) ** 2 && f2 < (3 * L) ** 2)) f2 = (0.8 * L) ** 2; // seen from straight above the lens cannot be told, and hardly matters
  return Math.sqrt(((n[0]! ** 2 + n[1]! ** 2) / f2 + n[2]! ** 2) / ((m[0]! ** 2 + m[1]! ** 2) / f2 + m[2]! ** 2));
}
function quad(points: Point[]): Point[] | null {
  const r = measureContour(points); let q: Point[] = [];
  for (const t of [0.012, 0.02, 0.03, 0.045]) { q = approxPolygon(points, { tolerance: r.perimeter * t }); if (q.length <= 4) break; }
  if (q.length !== 4) return null;
  q = orderCorners(q);
  for (let i = 0; i < 4; i++) { const a = q[i]!, b = q[(i + 1) % 4]!, c = q[(i + 2) % 4]!; if ((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) <= 0.05 * dist(a, b) * dist(b, c)) return null; }
  return measureContour(q).area > 0.8 * r.area ? q : null;
}
function hull(points: Point[]): Point[] {
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y), half = (q: Point[]) => { const r: Point[] = []; for (const c of q) { while (r.length > 1 && (r[r.length - 1]!.x - r[r.length - 2]!.x) * (c.y - r[r.length - 2]!.y) - (r[r.length - 1]!.y - r[r.length - 2]!.y) * (c.x - r[r.length - 2]!.x) <= 0) r.pop(); r.push(c); } r.pop(); return r; };
  return [...half(p), ...half(p.reverse())];
}

export function findSheet(cv: LensCV, image: ImageLike, o: { aspect?: number } = {}): { corners: [Point, Point, Point, Point]; aspect: number; flatness: number; cut: boolean; bow: number } | null {
  const fn = "findSheet", s = source(fn, image); options(fn, o, ["aspect"]); if (o.aspect !== undefined) num(fn, "aspect", o.aspect, 0.05, 20);
  if (Math.min(s.w, s.h) < 32) return null;
  const full = cv.gaussianBlur(cv.toGray(image)), k = Math.max(1, Math.max(s.w, s.h) / 800), W = Math.round(s.w / k), H = Math.round(s.h / k);
  const small = cv.gaussianBlur(k > 1 ? cv.resize(full, { width: W, height: H, method: "area" }) : full), log = { ...small, data: small.data.slice() }, table = Uint8Array.from({ length: 256 }, (_, v) => 45.98 * Math.log(1 + v));
  for (let i = 0; i < W * H; i++) log.data[i] = table[small.data[i]!]!;
  const found: Point[][] = [], add = (mask: Image) => {
    const { components, labels } = cv.components(mask);
    for (const c of components) {
      if (c.area < 0.05 * W * H || c.area > 0.98 * W * H) continue;
      const one = new Uint8Array(W * H); for (let i = 0; i < one.length; i++) one[i] = labels[i] === c.label ? 1 : 0;
      const outer = cv.findContours({ width: W, height: H, channels: 1, data: one }).sort((a, b) => b.points.length - a.points.length)[0]!.points, q = quad(outer) ?? quad(hull(outer)); if (q) found.push(q);
    }
  };
  // Edges of the logarithm depend on the ratio paper : table, not on how strong the light is there.
  for (const [low, high] of [[60, 150], [30, 80], [15, 40]] as const) { const e = cv.morphology(cv.canny(log, { low, high }), { operation: "dilate" }); for (let i = 0; i < e.data.length; i++) e.data[i] = 255 - e.data[i]!; add(e); }
  for (let v = 30; v < 240; v *= 1.2) add(cv.threshold(small, { value: Math.round(v) }));
  let best: Point[] | null = null, top = 0, cut = false; const off = Math.max(3, 0.008 * Math.max(W, H));
  // When nothing fits, bright things on the table may touch the paper: remove what is narrower than a tenth of the image, and look again.
  for (const again of [false, true]) { if (best) break; if (again) { found.length = 0; for (let v = 60; v < 240; v *= 1.12) add(cv.morphology(cv.threshold(small, { value: Math.round(v) }), { operation: "open", size: Math.round(Math.min(W, H) * 0.05) * 2 + 1 })); }
  for (const q of found) {
    let least = 1, goesOn = false;
    for (let i = 0; i < 4; i++) {
      const a = q[i]!, b = q[(i + 1) % 4]!, l = dist(a, b), nx = -(b.y - a.y) / l * off, ny = (b.x - a.x) / l * off; const edge = (from: number, to: number, least: number) => { // share of the stretch where the inside (clockwise on screen) is brighter than the outside, and by how much
        let ok = 0, n = 0, sum = 0;
        for (let j = 0; j < 23; j++) { const t = from + (to - from) * j / 22, x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t; if (x < off || y < off || x > W - 1 - off || y > H - 1 - off) continue; n++; const d = sample(log.data, W, H, x + nx, y + ny) - sample(log.data, W, H, x - nx, y - ny); if (d > least) { ok++; sum += d; } }
        return n > 8 ? { share: ok / n, step: sum / (ok || 1) } : { share: 0, step: 0 };
      };
      const own = edge(0.04, 0.96, 6), like = Math.max(6, 0.5 * own.step); least = Math.min(least, own.share);
      // The edge of a whole sheet ends at its corners. If it goes on, a shadow has cut the sheet in two and this is only one piece.
      if (edge(-0.16, -0.04, like).share > 0.8 || edge(1.04, 1.16, like).share > 0.8) goesOn = true;
    }
    if (least < 0.6) continue;
    const wrong = o.aspect ? miss(trueAspect(q, W, H), o.aspect) : 0, score = measureContour(q).area * least * Math.exp(-((wrong / 0.12) ** 2)) * (goesOn ? 0.1 : 1);
    if (score > top) { top = score; best = q; cut = goesOn; }
  } }
  if (!best) return null;
  // Place each side exactly: across the side, find where the brightness is halfway between the paper and the table there. Then fit a line, ignoring outliers.
  let q = best.map(p => ({ x: (p.x + 0.5) * k - 0.5, y: (p.y + 0.5) * k - 0.5 })), flatness = 0;
  for (const reach of [Math.max(6, 0.012 * Math.max(s.w, s.h)), Math.max(5, 0.006 * Math.max(s.w, s.h))]) {
    const lines: [number, number, number][] = []; flatness = 0;
    for (let i = 0; i < 4; i++) {
      const a = q[i]!, b = q[(i + 1) % 4]!, l = dist(a, b), ux = (b.x - a.x) / l, uy = (b.y - a.y) / l, R = Math.ceil(reach), hit: [number, number][] = [];
      for (let j = 0; j < 80; j++) {
        const t = l * (0.03 + 0.94 * j / 79), v: number[] = []; for (let r = -R; r <= R; r++) { const x = a.x + ux * t - uy * r, y = a.y + uy * t + ux * r; v.push(x < 0 || y < 0 || x > s.w - 1 || y > s.h - 1 ? NaN : sample(full.data, s.w, s.h, x, y)); }
        if (v.some(Number.isNaN)) continue;
        const c = Math.max(2, R >> 1), out = median(v.slice(0, c)), inn = median(v.slice(-c)); if (inn - out < 0.12 * inn + 3) continue;
        const m = (inn + out) / 2; let at = NaN, near = Infinity; for (let r = 0; r < 2 * R; r++) if (v[r]! <= m && v[r + 1]! > m) { const p = r + (m - v[r]!) / (v[r + 1]! - v[r]!) - R; if (Math.abs(p) < near) { near = Math.abs(p); at = p; } }
        if (near < Infinity) hit.push([t, at]);
      }
      if (hit.length < 12) return null;
      // Start from the line most samples agree with, then least squares on those near it.
      let bestLine = [0, 0] as [number, number], count = -1;
      for (let x = 0; x < hit.length; x += 3) for (let y = x + (hit.length >> 2); y < hit.length; y += 3) { const m = (hit[y]![1] - hit[x]![1]) / (hit[y]![0] - hit[x]![0]), c = hit[x]![1] - m * hit[x]![0]; let n = 0; for (const [t, d] of hit) if (Math.abs(d - m * t - c) < 1.5) n++; if (n > count) { count = n; bestLine = [m, c]; } }
      let use = hit.filter(([t, d]) => Math.abs(d - bestLine[0] * t - bestLine[1]) < 2); if (use.length < 8) use = hit;
      const mt = mean(use.map(p => p[0])), md = mean(use.map(p => p[1])), m = use.reduce((z, [t, d]) => z + (t - mt) * (d - md), 0) / (use.reduce((z, [t]) => z + (t - mt) ** 2, 0) || 1), c = md - m * mt;
      flatness = Math.max(flatness, median(hit.map(([t, d]) => Math.abs(d - m * t - c))) / l);
      const p1 = { x: a.x - uy * c, y: a.y + ux * c }, p2 = { x: a.x + ux * l - uy * (m * l + c), y: a.y + uy * l + ux * (m * l + c) }; lines.push([p1.y - p2.y, p2.x - p1.x, p1.x * p2.y - p2.x * p1.y]);
    }
    q = [3, 0, 1, 2].map((i, j) => { const [a, b, c] = lines[i]!, [d, e, f] = lines[j]!, z = a * e - b * d; return { x: (b * f - c * e) / z, y: (c * d - a * f) / z }; });
    if (!q.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))) return null;
  }
  // A curled sheet: its corners are nearer to the camera than the middle of its sides, so the sides are bowed. Follow each side from its middle outwards.
  let bow = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i]!, b = q[(i + 1) % 4]!, l = dist(a, b), ux = (b.x - a.x) / l, uy = (b.y - a.y) / l, R = Math.ceil(0.03 * Math.max(s.w, s.h)), pick: [number, number][] = [];
    const across = (t: number, near: number) => {
      let at = NaN, close = Infinity; const read = (r: number) => { const x = a.x + ux * l * t - uy * r, y = a.y + uy * l * t + ux * r; return x < 0 || y < 0 || x > s.w - 1 || y > s.h - 1 ? NaN : sample(full.data, s.w, s.h, x, y); };
      for (let r = near - 6; r <= near + 6; r += 0.5) { const o = (read(r - 3) + read(r - 4)) / 2, n = (read(r + 3) + read(r + 4)) / 2, m = (o + n) / 2; if (n - o > 0.12 * n + 3 && read(r) <= m && read(r + 0.5) > m && Math.abs(r - near) < close) { close = Math.abs(r - near); at = r + 0.5 * (m - read(r)) / (read(r + 0.5) - read(r)); } }
      return Math.abs(at) < R ? at : NaN;
    };
    for (const step of [-0.01, 0.01]) { let near = 0; for (let t = 0.5; t > 0.02 && t < 0.98; t += step) { const at = across(t, near); if (!Number.isNaN(at)) { pick.push([t, at]); near = at; } } }
    const third = (lo: number, hi: number) => median(pick.filter(([t]) => t >= lo && t < hi).map(h => h[1])), m = third(0.42, 0.58), e1 = third(0.02, 0.1), e2 = third(0.9, 0.98), c = q[(i + 2) % 4]!, d = q[(i + 3) % 4]!;
    const v = Math.abs(m - (e1 + e2) / 2) / ((dist(b, c) + dist(d, a)) / 4); if (v > bow) bow = v;
  }
  return { corners: q as [Point, Point, Point, Point], aspect: trueAspect(q, s.w, s.h), flatness, cut, bow };
}

export interface MeasureOptions { sheet: { width: number; height: number }; minArea?: number;
  /** "card": a bank card or ID card (85.6 x 54.0 mm, ISO 7810 ID-1) lies on the sheet, and `sheet` is in mm. All sizes are corrected by it, which removes most of the error of a sheet that does not lie flat. Put it next to the parts. */
  ruler?: "card" }
export function measureOnSheet(cv: LensCV, image: ImageLike, o: MeasureOptions): Measurement {
  const fn = "measureOnSheet", s = source(fn, image); options(fn, o ?? null as never, ["sheet", "minArea", "ruler"]);
  if (o.ruler !== undefined && o.ruler !== "card") fail("BAD_OPTION", `${fn}: ruler must be "card", got ${show(o.ruler)}.`);
  if (!o.sheet || typeof o.sheet !== "object") fail("BAD_OPTION", `${fn}: sheet must be { width, height } of the paper, for example { width: 297, height: 210 } for A4 in mm, got ${show(o.sheet)}.`);
  options(`${fn}: sheet`, o.sheet, ["width", "height"]);
  let SW = num(fn, "sheet.width", o.sheet.width, 1e-6), SH = num(fn, "sheet.height", o.sheet.height, 1e-6); const unit = Math.sqrt(SW * SH) / 250, minArea = num(fn, "minArea", o.minArea ?? 10 * unit * unit, 0);
  const warnings: MeasureWarning[] = [], warn = (code: WarningCode, message: string, part?: number) => { warnings.push(part === undefined ? { code, message } : { code, message, part }); };
  let card: number | null = null;
  const done = (parts: MeasuredPart[], sheet: Point[] | null): Measurement => ({ parts, sheet, warnings, reliable: !warnings.length, ...(o.ruler ? { ruler: card } : {}) });
  const gray = cv.toGray(image), found = findSheet(cv, gray, { aspect: SW / SH });
  if (!found) { warn("SHEET_NOT_FOUND", "No sheet of paper found. All four corners must be visible, on a background clearly darker than the paper."); return done([], null); }
  let c: Point[] = found.corners; const r = found.aspect; let aspect = r;
  if (Math.abs(Math.log(r * SW / SH)) < Math.abs(Math.log(r * SH / SW))) { c = [c[1]!, c[2]!, c[3]!, c[0]!]; aspect = 1 / r; } // the sheet lies the other way round
  const odd = Math.abs(Math.log(aspect * SH / SW)), wrongShape = () => warn("SHEET_SHAPE", "The shape of the paper does not match the given size. Check the paper size, that the photo is not cropped, and that no strong shadow lies across the paper.");
  if (found.cut || odd > (o.ruler ? 0.12 : 0.02)) wrongShape();
  else if (o.ruler && odd > 0.005) { const f = Math.sqrt(aspect * SH / SW); SW *= f; SH /= f; } // go by the shape it has in the photo: the card will tell the size
  const curl = found.bow > 0.002 ? found.bow : 0;
  if (found.flatness > 0.0025 || found.bow > 0.008) warn("SHEET_NOT_FLAT", "The paper does not lie flat: its edges are not straight. Things on it come out too small or too large. Lay it flat, or use another sheet.");
  const px = mean([dist(c[0]!, c[1]!) / SW, dist(c[2]!, c[3]!) / SW, dist(c[1]!, c[2]!) / SH, dist(c[3]!, c[0]!) / SH]), k = Math.min(px * 1.1, Math.sqrt(5e6 / (SW * SH))), inset = 2 * unit;
  if (px * unit < 2.2) warn("LOW_RESOLUTION", "The paper is too small in the photo. Move closer or use a larger photo.");
  // Straighten the sheet, leaving out a thin rim where the paper edge itself is.
  const W = Math.round((SW - 2 * inset) * k), H = Math.round((SH - 2 * inset) * k), at = (x: number, y: number) => ({ x: (x - inset) * k - 0.5, y: (y - inset) * k - 0.5 });
  const m = perspectiveTransform(c, [at(0, 0), at(SW, 0), at(SW, SH), at(0, SH)]), back = perspectiveTransform([at(0, 0), at(SW, 0), at(SW, SH), at(0, SH)], c);
  const top = cv.warpPerspective(cv.gaussianBlur(gray), { matrix: m, width: W, height: H }), uneven = (f: { darkest: number; brightest: number }) => f.darkest < 0.28 * f.brightest;
  let wide = 0.4 * Math.min(W, H), flat = flattenLight(cv, top, { size: wide });
  // A thing larger than that looks like dark paper. Try again with a size that only a nearly paper-sized thing exceeds.
  if (uneven(flat) || flat.darkest < 45) { const again = flattenLight(cv, top, { size: 0.9 * Math.min(W, H) }); if (!uneven(again) && again.darkest >= 45) { flat = again; wide = 0.9 * Math.min(W, H); } }
  if (flat.darkest < 45) warn("TOO_DARK", "Part of the paper is too dark to measure reliably. Add light or move the shadow away.");
  if (flat.brightest > 253) warn("TOO_BRIGHT", "Part of the paper is overexposed, which makes parts look smaller. Reduce the light or exposure.");
  if (uneven(flat)) warn("LIGHT_TOO_UNEVEN", "The light is too uneven. Turn the paper or add light from the dark side.");
  // Darkness compared with the paper, 0 to 200. In a color photo the darkest of red, green and blue counts: yellow is as bright as paper in gray, but not in blue.
  const inv: Image = { width: W, height: H, channels: 1, data: flat.data }, v = inv.data, plain = v.slice(); // plain: how much the color differs from gray
  for (let i = 0; i < v.length; i++) { v[i] = WHITE - v[i]!; plain[i] = 0; }
  if (s.c > 1) {
    const color = cv.warpPerspective(cv.gaussianBlur(image), { matrix: m, width: W, height: H }), low = v.slice().fill(255), high = v.slice().fill(0);
    for (let ch = 0; ch < 3; ch++) {
      const one = new Uint8ClampedArray(W * H); for (let i = 0, j = ch; i < one.length; i++, j += color.channels) one[i] = color.data[j]!;
      const f = flattenLight(cv, { width: W, height: H, channels: 1, data: one }, { size: wide }).data;
      for (let i = 0; i < f.length; i++) { const d = Math.max(0, WHITE - f[i]!); if (d < low[i]!) low[i] = d; if (d > high[i]!) high[i] = d; }
    }
    for (let i = 0; i < v.length; i++) { v[i] = high[i]!; plain[i] = high[i]! - low[i]!; }
  }
  const outlines = (level: number, image = inv) => cv.findSubpixelContours(image, { level }).filter(q => !q.hole && q.points.length > 2).map(q => ({ points: q.points, ...measureContour(q.points) })).filter(q => q.area >= minArea * k * k);
  const faint = outlines(40);
  // Pale things: too bright to count as parts, but with a clear edge, unlike a soft shadow.
  const missed = (known: { points: Point[] }[]) => {
    const pale = cv.gaussianBlur(flattenLight(cv, top, { size: wide }, 0.95), { size: 9 }), z = pale.data; let bright = 0, noise = 0;
    for (let i = 0; i < z.length; i += 7) if (z[i]! > WHITE) { bright++; noise += z[i]! - WHITE; }
    for (let i = 0; i < z.length; i++) z[i] = WHITE - z[i]!;
    const level = Math.max(8, 3 * noise / (bright || 1)), gap = unit * k, far = (p: Point, d: number) => known.every(a => a.points.every(b => Math.abs(b.x - p.x) > d || dist(b, p) > d));
    return outlines(level, pale).some(q => {
      const n = q.points.length; let clear = 0; // points with a sharp edge that is not the edge of a known part
      for (let i = 0; i < 48; i++) {
        const j = Math.floor(i * n / 48), p = q.points[j]!, a = q.points[(j + n - 3) % n]!, b = q.points[(j + 3) % n]!, l = dist(a, b) || 1, nx = -(b.y - a.y) / l * gap, ny = (b.x - a.x) / l * gap, step = (t: number) => Math.abs(sample(z, W, H, p.x + nx * t, p.y + ny * t) - sample(z, W, H, p.x - nx * t, p.y - ny * t));
        if (step(1) > level + 3 && (step(1) > 0.7 * step(2.5) ? far(p, 1.5 * gap) : step(1) > 2.5 * level && far(p, 4 * gap))) clear++;
      }
      return clear >= 10;
    });
  };
  const parts: MeasuredPart[] = [], unsure: number[] = [], known: { points: Point[] }[] = [], shades: number[] = [], raw: Point[][] = [], soft: boolean[] = [], cover = new Uint8Array(W * H); let unclear = false;
  const atEdge = () => { if (!warnings.some(w => w.code === "PART_AT_EDGE")) warn("PART_AT_EDGE", "A part or a shadow touches the edge of the paper and was left out. If it is a part, move it fully onto the paper."); };
  const mm = (p: Point) => ({ x: (p.x + 0.5) / k + inset, y: (p.y + 0.5) / k + inset });
  const cut = (d: ArrayLike<number>, X: number, Y: number, w: number, h: number): Image => { const o = new Uint8ClampedArray(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o[y * w + x] = d[(Y + y) * W + X + x]!; return { width: w, height: h, channels: 1, data: o }; };
  type Found = { points: Point[]; area: number; perimeter: number; centroid: Point; length: number; breadth: number; angle: number; center: Point; corners: Point[] };
  const measured = (points: Point[]): Found => ({ points, ...measureContour(points), ...minAreaRect(points) });
  // Everything at least a little darker than the paper, one blob at a time: a part, parts close together, a part with its shadow, or only a shadow.
  const touches = (b: Rect) => b.x < 1 || b.y < 1 || b.x + b.width > W - 2 || b.y + b.height > H - 2, todo = faint.sort((a, b) => b.area - a.area).map(blob => ({ blob, shadow: false }));
  for (const { blob, shadow } of todo) {
    const b = blob.bounds, first = blob.points[0]!; if (cover[Math.min(H - 1, Math.round(first.y)) * W + Math.min(W - 1, Math.round(first.x))]) continue; // print on a part
    if (touches(b)) {
      known.push(blob);
      // A shadow that comes in over the edge of the paper may have parts in it. Look for something clearly darker inside.
      // The right level differs from place to place, so try many and keep the outline that is sharp almost all the way round.
      const zone = fill(blob.points, W, H), within = (z: Uint8Array, q: { points: Point[] }) => { const p = q.points[0]!; return !!z[Math.min(H - 1, Math.round(p.y)) * W + Math.min(W - 1, Math.round(p.x))]; };
      const sharp = (p: Point[]) => { const n = p.length, step: number[] = []; for (let i = 0; i < 64; i++) { const j = Math.floor(i * n / 64), a = p[(j + n - 4) % n]!, c = p[(j + 4) % n]!, l = dist(a, c) || 1, nx = -(c.y - a.y) / l * 4, ny = (c.x - a.x) / l * 4, q = p[j]!; step.push(Math.abs(sample(v, W, H, q.x + nx, q.y + ny) - sample(v, W, H, q.x - nx, q.y - ny))); } return step.sort((a, b) => a - b)[12]!; };
      const all: { q: (typeof faint)[0]; score: number }[] = []; let stuck = false;
      for (let level = 55; level <= 175; level += 10) for (const q of outlines(level)) if (within(zone, q)) { if (!touches(q.bounds)) all.push({ q, score: sharp(q.points) }); else if (level > 140) stuck = true; }
      all.sort((a, b) => b.q.area - a.q.area); const taken: Uint8Array[] = [], free: typeof faint = [];
      for (const { q, score } of all) {
        if (score < 30 || taken.some(z => within(z, q))) continue;
        const z = fill(q.points, W, H); if (all.some(o => o.q.area > 0.3 * q.area && o.score > 1.3 * score && within(z, o.q))) continue; // a sharper outline inside: this one still has shadow in it
        taken.push(z); free.push(q);
      }
      todo.push(...free.map(q => ({ blob: q, shadow: true })));
      if (!free.length || stuck) atEdge();
      continue;
    }
    const X = Math.max(0, Math.floor(b.x) - 8), Y = Math.max(0, Math.floor(b.y) - 8), w = Math.min(W, Math.ceil(b.x + b.width) + 9) - X, h = Math.min(H, Math.ceil(b.y + b.height) + 9) - Y, crop = cut(v, X, Y, w, h), tint = cut(plain, X, Y, w, h), local = { points: blob.points.map(p => ({ x: p.x - X, y: p.y - Y })) };
    const mask = fill(local.points, w, h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x]) cover[(Y + y) * W + X + x] = 1;
    const count = new Uint32Array(256); let inside = 0;
    for (let i = 0; i < mask.length; i++) if (mask[i]) { count[crop.data[i]!]!++; inside++; } else crop.data[i] = Math.min(crop.data[i]!, 40); // neighbors do not belong to this blob
    const share = (f: number) => { let a = 0, d = 255; for (; d > 0; d--) { a += count[d]!; if (a > inside * f) break; } return d; }, dark = share(Math.min(0.1, 30 * unit * unit * k * k / inside));
    const shift = (p: Point) => ({ x: p.x + X, y: p.y + Y }), add = (r: Found, u: number, doubtful: boolean, shade: number, firm = doubtful) => { shades.push(shade); soft.push(!firm); // soft: in doubt only because its rim is paler or its surroundings darker
      raw.push(r.points.map(shift));
      parts.push({ length: r.length / k, breadth: r.breadth / k, area: r.area / k / k, perimeter: r.perimeter / k, angle: r.angle, center: mm(shift(r.center)), uncertainty: u, corners: transformPoints(r.corners.map(shift), back), outline: transformPoints(approxPolygon(r.points, { tolerance: 0.4 }).map(shift), back) });
      if (doubtful || r.breadth / k * px < 11 || u > Math.max(0.3 * unit, 0.02 * r.breadth / k)) unsure.push(parts.length - 1);
    };
    if (dark < 60) { unclear = true; known.push(blob); continue; }
    const inner = (level: number) => outlines(level, crop), mid = inner(dark * 0.5), plain1: { r: Found; u: number; doubtful: boolean; shade: number }[] = []; let even = mid.length > 0 && !shadow;
    const near = (p: Point, q: { centroid: Point; bounds: { width: number; height: number } }) => dist(p, q.centroid) < 0.2 * Math.hypot(q.bounds.width, q.bounds.height) + 2;
    if (LEVELS.some(f => inner(dark * (1 - f)).length !== mid.length)) even = false;
    for (const q of even ? mid : []) {
      // Well inside, an evenly dark part has one darkness. Two of them mean a pattern, or a shadow that has grown onto the part.
      const body = fill(q.points, w, h), tally = new Uint32Array(256); let n = 0, own = 255; for (let i = 0; i < body.length; i++) if (body[i] && crop.data[i]! > dark / 2) { tally[crop.data[i]!]!++; n++; }
      for (let a = 0; own > 0; own--) { a += tally[own]!; if (a > n * 0.4) break; }
      const smooth = cv.gaussianBlur(crop).data, solid = cv.morphology({ ...crop, data: crop.data.map((d, i) => body[i] && d > own / 2 ? 255 : 0) }, { operation: "erode", size: 5 }).data; let all = 0, odd = 0;
      for (let i = 0; i < solid.length; i++) if (solid[i]) { all++; if (Math.abs(smooth[i]! - own) <= 0.05 * own + 4) solid[i] = 0; }
      for (const z of cv.morphology({ ...crop, data: solid }, { operation: "open" }).data) if (z) odd++; // a line one or two pixels wide is only the blurred edge
      const others = LEVELS.map(f => inner(own * (1 - f)).filter(z => near(q.centroid, z)).map(z => measured(z.points)).sort((a, b) => Math.abs(a.area - q.area) - Math.abs(b.area - q.area))[0]);
      if (odd > 0.015 * all || others.some(z => !z)) { even = false; break; }
      const r = others[1]!, e = edges(r.points, crop, tint, own);
      // A soft but even edge moves in and out equally around the middle level. What does not cancel out points to a shadow.
      const doubt = (key: "length" | "breadth") => { const [a, , b, z] = others as Found[], t = r[key]; return (Math.abs((a![key] + b![key]) / 2 - t) + Math.abs(a![key] - b![key]) / 8 + Math.abs(z![key] - b![key]) / 8) / k; };
      plain1.push({ r, u: Math.max(doubt("length"), doubt("breadth"), e.inward), doubtful: e.inward > 0.25 * unit || e.shaded > 0.15, shade: (e.neutral ? 1 : -1) * own });
    }
    if (even) { for (const q of plain1) { add(q.r, q.u, q.doubtful, q.shade); known.push({ points: q.r.points.map(shift) }); } continue; }
    // A part with a pattern: only its outer edge counts. Move every point of the blob's outline to where the darkness is halfway between just outside and just inside.
    let e = edges(local.points, crop, tint, dark, shadow), r = measured(e.points), trimmed = false;
    if (r.area < minArea * k * k) { unclear = true; known.push(blob); continue; }
    if (shadow && (e.outside > 130 || !e.plainOutside)) { atEdge(); continue; } // print on a thing at the edge, not a part in a shadow
    // A paler gray strip along some of the sides, but not all: most likely the shadow of a slightly raised part. Measure the dark part without it, and still ask to check.
    if (e.gray > 0.08 && e.strip < 0.8 * dark) {
      const core = inner((e.strip + dark) / 2).sort((a, b) => b.area - a.area)[0];
      const along = core ? core.points.filter((_, i) => i % 5 === 0) : [], shared = along.filter(p => r.points.some(q => Math.abs(q.x - p.x) < 2.5 && Math.abs(q.y - p.y) < 2.5)).length / (along.length || 1); // where both outlines agree there is no strip
      if (core && shared > 0.2 && core.area > 0.6 * r.area && core.area < 0.985 * r.area) { const f = edges(core.points, crop, tint, dark, true), t = measured(f.points); if (f.weak < 0.1 && t.area < r.area && t.area / (t.length * t.breadth) > r.area / (r.length * r.breadth) - 0.01) { e = f; r = t; trimmed = true; } }
    }
    // Two or more dark areas of some size: parts close together, or one part with a pale band.
    const split = LEVELS.some(f => { const a = inner(dark * (1 - f)).map(q => q.area).sort((x, y) => y - x); return a.length > 1 && a[1]! > 0.1 * blob.area; });
    add(r, e.rough, shadow || trimmed || split || e.shaded > 0.1 || e.weak > 0.1 || e.gray > 0.08, (e.neutral ? 1 : -1) * dark, shadow || trimmed || split || e.weak > 0.1); known.push({ points: r.points.map(shift) }, blob);
  }
  // An even gray area, clearly paler than the darkest part, may be the shadow of something else. A colored one is not.
  const deepest = Math.max(...shades.map(Math.abs)); shades.forEach((d, i) => { if (d > 0 && d < 145 && d < 0.9 * deepest && !unsure.includes(i)) unsure.push(i); });
  unclear ||= missed(known); findPale();
  if (o.ruler) useCard();
  else if (curl) for (const p of parts) p.uncertainty += curl * p.length;
  if (unclear) warn("PARTS_UNCLEAR", UNCLEAR);
  for (const i of unsure) warn("SIZE_UNCERTAIN", `The outline of part ${i} may include a shadow or leave out a pale rim, or it is blurred, very thin very close to another part, or near a raised edge of the paper. Check the outline, move the light, or use a plain dark part.`, i);
  return done(parts, c);

  /** Look for white things, and drop the print and the shadows on them that were taken for parts. */
  function findPale(): void {
    for (const q of paleThings(cv, top, k * unit, cover)) {
      const on = parts.map((p, i) => { const r = minAreaRect(raw[i]!); return { i, area: p.area * k * k, away: dist(r.center, q.center), l: r.length, b: r.breadth }; });
      if (on.some(p => p.away < 0.5 * q.length && p.area > 0.5 * q.area || p.area > q.area && p.away < (p.l + q.breadth) / 2)) continue; // measured already
      // Two colored parts that reach its edge on several sides: only the paper between them, not a white thing with print on it.
      const near = (a: Point) => q.points.some((b, i) => { const c = q.points[(i + 1) % q.points.length]!, l = dist(b, c) || 1, t = Math.max(0, Math.min(1, ((a.x - b.x) * (c.x - b.x) + (a.y - b.y) * (c.y - b.y)) / l / l)); return Math.hypot(b.x + (c.x - b.x) * t - a.x, b.y + (c.y - b.y) * t - a.y) < 1.5 * unit * k; });
      if (on.filter(p => shades[p.i]! < 0 && p.area > 0.1 * q.area && raw[p.i]!.filter(near).length > 0.35 * raw[p.i]!.length).length > 1) { unclear = true; continue; }
      const zone = fill(q.points, W, H), drop = new Set(on.filter(p => { let n = 0, z = 0; for (const a of raw[p.i]!) { z++; const x = Math.round(a.x), y = Math.round(a.y); if (x >= 0 && y >= 0 && x < W && y < H && zone[y * W + x]) n++; } return n > 0.25 * z || p.away < 0.5 * q.breadth; }).map(p => p.i));
      const left = <T>(a: T[]) => a.filter((_, i) => !drop.has(i)), sure = left(parts.map((_, i) => unsure.includes(i)));
      for (const a of [parts, raw, soft, shades] as unknown[][]) a.splice(0, a.length, ...left(a));
      unsure.splice(0, unsure.length, ...sure.flatMap((u, i) => u ? [i] : []), parts.length);
      const r = minAreaRect(q.corners); raw.push(q.points); soft.push(false); shades.push(0);
      parts.push({ length: q.length / k, breadth: q.breadth / k, area: q.area / k / k, perimeter: measureContour(q.points).perimeter / k, angle: r.angle, center: mm(q.center), uncertainty: Math.max(0.6 * unit, 0.02 * q.breadth / k), corners: transformPoints(q.corners, back), outline: transformPoints(q.points, back) });
    }
  }

  /** Find the card among the parts and correct all sizes by it. */
  function useCard(): void {
    const like = parts.map((_, i) => ({ i, m: cardShape(raw[i]!, k) })).filter((q): q is { i: number; m: number[] } => !!q.m);
    if (!like.length) { if (odd > 0.02 && odd <= 0.12 && !found!.cut) wrongShape(); return warn("RULER_NOT_FOUND", "No card of 85.6 x 54.0 mm was found, so nothing was corrected by it. Lay a dark or colored card flat on the paper, next to the things to measure, and check the paper size."); }
    card = like[0]!.i; const M = like[0]!.m;
    if (like.some(q => { const r = minAreaRect(transformPoints(raw[q.i]!, M)); return Math.abs(r.length / 85.6 - 1) > 0.01 || Math.abs(r.breadth / 53.98 - 1) > 0.01; })) warn("RULER_UNCLEAR", "More than one thing looks like the card, and their sizes differ. Leave only one card on the paper.");
    // A pale rim or a shadow would change the proportions of the card. If they are right, its outline is.
    else if (unsure.includes(card) && soft[card] && Math.abs(Math.log(parts[card]!.length / parts[card]!.breadth / (85.6 / 53.98))) < 0.004) unsure.splice(unsure.indexOf(card), 1);
    else if (unsure.includes(card)) warn("RULER_UNCLEAR", "The outline of the card is not clear, so all sizes may be off. Move the light, or use a plain dark card.", card);
    const s = Math.sqrt(85.6 * 53.98 / (parts[card]!.length * parts[card]!.breadth)); // a flat sheet of the right shape also has the right size, unless the "card" is something else
    if (Math.abs(s - 1) > 0.02 + 2.5 * (odd + found!.bow)) warn("RULER_UNCLEAR", "The paper and the card do not agree on the scale. Check the paper size, and that the thing found is really a card of 85.6 x 54.0 mm.", card);
    parts.forEach((p, i) => {
      if (curl * Math.max(Math.abs(2 * p.center.x / SW - 1), Math.abs(2 * p.center.y / SH - 1)) ** 2 > 0.0012 && !unsure.includes(i)) unsure.push(i); // near an edge that may be raised
      const away = dist(p.center, parts[card!]!.center); // the further from the card, the less it tells about a curled sheet
      const z = transformPoints(raw[i]!, M), r = { ...measureContour(z), ...minAreaRect(z) };
      Object.assign(p, { length: r.length, breadth: r.breadth, area: r.area, perimeter: r.perimeter, angle: r.angle, center: { x: r.center.x + inset, y: r.center.y + inset }, uncertainty: p.uncertainty + curl * r.length * away / 100 });
    });
  }

  /** Look across the edge at every point of an outline, and move the point to the true edge. The shares say at how many points something is wrong. */
  function edges(p: Point[], z: Image, tint: Image, own: number, shadow = false) {
    const n = p.length, out = Math.ceil(5), reach = Math.max(8, Math.ceil(2.5 * unit * k)), off: number[] = [], nor: Point[] = [], bad = { shaded: 0, weak: 0, gray: 0, neutral: 0 }, inward: number[] = [], beyond: number[] = [], strip: number[] = []; let used = 0, tinted = 0;
    const see = (im: Image, a: Point, d: Point, t: number) => (sample(im.data, im.width, im.height, a.x + d.x * t, a.y + d.y * t) + sample(im.data, im.width, im.height, a.x + d.x * t + d.y, a.y + d.y * t - d.x) + sample(im.data, im.width, im.height, a.x + d.x * t - d.y, a.y + d.y * t + d.x)) / 3;
    let turn = 0; for (let i = 0; i < n; i++) { const a = p[i]!, b = p[(i + 1) % n]!; turn += a.x * b.y - b.x * a.y; }
    for (let i = 0; i < n; i++) {
      const c = p[i]!, a = p[(i + n - 4) % n]!, b = p[(i + 4) % n]!, l = dist(a, b) || 1, s = turn > 0 ? 1 : -1, d = { x: -(b.y - a.y) / l * s, y: (b.x - a.x) / l * s }; nor.push(d);
      if (l < 5) { off.push(NaN); continue; } // near a corner there is no clear direction
      const v: number[] = []; for (let t = -out - 5; t <= reach + 6; t++) v.push(see(z, c, d, t)); const V = (t: number) => { const x = Math.max(0, Math.min(v.length - 1.001, t + out + 5)), j = Math.floor(x); return v[j]! + (v[j + 1]! - v[j]!) * (x - j); };
      let steep = 0; for (let t = -2; t <= reach; t++) steep = Math.max(steep, V(t + 1) - V(t - 1));
      let e = -2; while (e < reach && !(V(e + 1) - V(e - 1) >= 0.5 * steep && V(e + 1) - V(e - 1) >= V(e + 2) - V(e))) e++;
      const outer = Math.min(V(e - 4), V(e - 5)), inner = median([V(e + 3), V(e + 4), V(e + 5)]), half = (outer + inner) / 2; let at = e - 3; while (at < e + 3 && V(at + 0.1) < half) at += 0.1;
      off.push(at); inward.push(e / k); used++;
      beyond.push(outer); if (see(tint, c, d, e - 5) > 0.12 * outer + 8) tinted++;
      if (outer - (shadow ? Math.min(V(e - 9), V(e - 10)) : 0) > 0.06 * Math.max(own, inner)) bad.shaded++; /* in an even shadow the edge is still where it is steepest */ if (inner - outer < 25) bad.weak++;
      if (see(tint, c, d, e + 4) < 0.12 * inner + 4) { bad.neutral++; if (inner < 0.9 * own) { bad.gray++; strip.push(inner); } } // a paler gray stretch may be a shadow
    }
    // Median along the outline: a letter at the edge must not pull single points.
    const R = Math.max(3, Math.round(1.2 * unit * k)), flat = off.map((_, i) => { const a: number[] = []; for (let j = -R; j <= R; j++) { const o = off[(i + j + n) % n]!; if (!Number.isNaN(o)) a.push(o); } return a.length ? median(a) : 0; });
    let sum = 0, m = 0; for (let i = 0; i < n; i++) if (!Number.isNaN(off[i]!)) { sum += Math.min(Math.abs(off[i]! - flat[i]!), 3); m++; }
    inward.sort((a, b) => a - b);
    return { points: p.map((q, i) => ({ x: q.x + nor[i]!.x * flat[i]!, y: q.y + nor[i]!.y * flat[i]! })), inward: used > 20 ? Math.max(0, inward[Math.floor(used * 0.88)]!) : 0, rough: (0.4 + sum / (m || 1)) / k, shaded: bad.shaded / (used || 1), weak: bad.weak / (used || 1), gray: bad.gray / (used || 1), neutral: bad.neutral > 0.5 * used, strip: strip.sort((a, b) => a - b)[strip.length >> 3] ?? 0, /* a low value: the rest may be the blurred edge of the part itself */ outside: median(beyond) ?? 0, plainOutside: tinted < 0.3 * used };
  }
}
/** If the outline looks like a bank card, the transform from pixels to mm that gives it exactly the shape of one. k: pixels per mm. */
function cardShape(p: Point[], k: number): number[] | null {
  const L = 85.6, B = 53.98, r = minAreaRect(p), C = r.corners, near = (a: number, t: number) => Math.abs(Math.log(a)) < t;
  if (!near(r.length / r.breadth / (L / B), 0.08) || !near(r.length * r.breadth / (L * B * k * k), 0.24)) return null;
  // The corners of a card have a radius of 3.18 mm, so its outline stays 1.3 mm away from the corners of the rectangle. Those of a business card touch.
  const gap = C.map(c => Math.min(...p.map(q => dist(c, q))) / k).sort((a, b) => a - b); if (gap[1]! < 0.7 || gap[2]! > 2.4) return null;
  // Fit a line to the straight part of each side.
  const sides = C.map((a, i) => {
    const b = C[(i + 1) % 4]!, l = dist(a, b), ux = (b.x - a.x) / l, uy = (b.y - a.y) / l, on: [number, number][] = [];
    for (let j = 0; j < p.length; j++) { const q = p[j]!, e = p[(j + 1) % p.length]!, n = Math.max(1, Math.round(dist(q, e))); for (let h = 0; h < n; h++) { const x = q.x + (e.x - q.x) * h / n - a.x, y = q.y + (e.y - q.y) * h / n - a.y, t = x * ux + y * uy, d = y * ux - x * uy; if (t > 0.1 * l && t < 0.9 * l && Math.abs(d) < 1.6 * k) on.push([t, d]); } }
    if (on.length < 0.6 * l) return null;
    let m = 0, c = 0, use = on;
    for (let z = 0; z < 3; z++) { const T = mean(use.map(q => q[0])), D = mean(use.map(q => q[1])); m = use.reduce((s, [t, d]) => s + (t - T) * (d - D), 0) / (use.reduce((s, [t]) => s + (t - T) ** 2, 0) || 1); c = D - m * T; const far = on.map(([t, d]) => Math.abs(d - m * t - c)), lim = Math.max(0.5, 2.5 * median([...far])); use = on.filter((_, j) => far[j]! <= lim); }
    if (use.length < 0.6 * on.length) return null;
    const o = { x: a.x - uy * c, y: a.y + ux * c }, dx = ux - uy * m, dy = uy + ux * m; return [dy, -dx, dx * o.y - dy * o.x] as const;
  });
  if (sides.some(q => !q)) return null;
  const q = [3, 0, 1, 2].map((i, j) => { const [a, b, c] = sides[i]!, [d, e, f] = sides[j]!, z = a * e - b * d; return { x: (b * f - c * e) / z, y: (c * d - a * f) / z }; });
  let u = { x: (q[1]!.x - q[0]!.x + q[2]!.x - q[3]!.x) / 2 / k, y: (q[1]!.y - q[0]!.y + q[2]!.y - q[3]!.y) / 2 / k }, v = { x: (q[3]!.x - q[0]!.x + q[2]!.x - q[1]!.x) / 2 / k, y: (q[3]!.y - q[0]!.y + q[2]!.y - q[1]!.y) / 2 / k };
  if (Math.hypot(u.x, u.y) < Math.hypot(v.x, v.y)) [u, v] = [v, u];
  const c = { x: mean(q.map(p => p.x)) / k, y: mean(q.map(p => p.y)) / k }, l = Math.hypot(u.x, u.y), turn = u.x * v.y - u.y * v.x > 0 ? 1 : -1, ux = u.x / l, uy = u.y / l, long = Math.hypot(q[1]!.x - q[0]!.x, q[1]!.y - q[0]!.y) > Math.hypot(q[2]!.x - q[1]!.x, q[2]!.y - q[1]!.y);
  // The true card, at the same place and in the same direction. Its four corners also tell how the paper is tilted there, whatever its edges do.
  const sign = long ? [[-1, -1], [1, -1], [1, 1], [-1, 1]] : [[-1, -1], [-1, 1], [1, 1], [1, -1]];
  return perspectiveTransform(q, sign.map(([a, b]) => ({ x: c.x + a! * L / 2 * ux - b! * B / 2 * uy * turn, y: c.y + a! * L / 2 * uy + b! * B / 2 * ux * turn })));
}
/** Pixels inside an outline. */
function fill(p: Point[], w: number, h: number): Uint8Array {
  const o = new Uint8Array(w * h), rows: number[][] = Array.from({ length: h }, () => []);
  for (let i = 0; i < p.length; i++) { let a = p[i]!, b = p[(i + 1) % p.length]!; if (a.y > b.y) [a, b] = [b, a]; for (let y = Math.max(0, Math.ceil(a.y)); y < b.y && y < h; y++) rows[y]!.push(a.x + (b.x - a.x) * (y - a.y) / (b.y - a.y)); }
  rows.forEach((r, y) => { r.sort((a, b) => a - b); for (let i = 0; i + 1 < r.length; i += 2) for (let x = Math.max(0, Math.ceil(r[i]!)); x <= r[i + 1]! && x < w; x++) o[y * w + x] = 1; });
  return o;
}

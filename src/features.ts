// Finds things again: printed things by marks in their picture, plain parts by their outline.
import { featuresBase64 } from "./features-wasm.js";
import { bool, fail, int, num, options, pts, show, source, type ImageLike, type Point } from "./base.js";
import { homography, solve, type V2 } from "./fit.js";
import { compare, ready, type Ready } from "./outline.js";
export { LensCVError } from "./base.js";
export type { ErrorCode, Image, ImageLike, Point } from "./base.js";

/** Marks of one picture: places that can be recognized again when the picture is turned, larger, smaller or brighter. */
export interface Marks {
  width: number; height: number; count: number;
  /** x, y, size and angle (radians) of each mark, strongest first. */
  points: Float32Array<ArrayBuffer>;
  /** 128 numbers for each mark that describe what is around it. */
  descriptors: Uint8Array<ArrayBuffer>;
}
export interface Match { from: Point; to: Point }
export interface FoundObject {
  /** Where the corners of the reference picture are in the photo: top-left, top-right, bottom-right, bottom-left of the reference. */
  corners: [Point, Point, Point, Point];
  center: Point;
  /** Turn against the reference in degrees, -180 to 180. Positive = clockwise on screen. */
  angle: number;
  /** Size against the reference: 0.5 = half as wide. */
  scale: number;
  /** 3x3 matrix from the reference to the photo. */
  matrix: number[];
  /** How much of the reference is really seen there, 0 to 1. Lower when something covers it. */
  score: number;
  /** Number of marks that agree. */
  matches: number;
}
export interface FoundOutline {
  /** Index in the outlines that were passed. */
  index: number;
  /** Mean gap between the two outlines after turning and scaling, as a fraction of the size (square root of the area). 0 = same. */
  difference: number;
  center: Point; angle: number; scale: number; mirrored: boolean;
}

const app = (m: readonly number[], x: number, y: number): V2 => { const w = m[6]! * x + m[7]! * y + m[8]!; return [(m[0]! * x + m[1]! * y + m[2]!) / w, (m[3]! * x + m[4]! * y + m[5]!) / w]; };

/** The 3x3 matrix that maps `from` to `to`, even when many of the pairs are wrong. `tolerance` in pixels. `used`: indexes of the pairs that fit. null when no matrix fits. */
export function fitPerspective(matches: readonly Match[], o: { tolerance?: number } = {}): { matrix: number[]; used: number[] } | null {
  const fn = "fitPerspective"; options(fn, o, ["tolerance"]); const tol = num(fn, "tolerance", o.tolerance ?? 3, 0.01, 1e4);
  if (!Array.isArray(matches)) fail("BAD_POINTS", `${fn}: needs a list of {from, to}, got ${show(matches)}.`);
  pts(fn, matches.map(m => m?.from), 4); pts(fn, matches.map(m => m?.to), 4);
  const A = matches.map(m => [m.from.x, m.from.y] as V2), B = matches.map(m => [m.to.x, m.to.y] as V2), n = A.length;
  let seed = 12345; const rnd = (k: number) => { seed = Math.imul(seed ^ seed >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0; return ((seed ^ seed >>> 13) >>> 0) % k; };
  const good = (m: number[], t: number) => { const r: number[] = []; for (let i = 0; i < n; i++) { const p = app(m, A[i]![0], A[i]![1]); if (Math.hypot(p[0] - B[i]![0], p[1] - B[i]![1]) <= t) r.push(i); } return r; };
  const turn = (P: V2[], a: number, b: number, c: number) => Math.sign((P[b]![0] - P[a]![0]) * (P[c]![1] - P[a]![1]) - (P[b]![1] - P[a]![1]) * (P[c]![0] - P[a]![0]));
  let best: number[] = [], M: number[] | null = null, need = 3000;
  for (let it = 0; it < need; it++) {
    const s = [rnd(n), rnd(n), rnd(n), rnd(n)]; if (new Set(s).size < 4) { if (n < 8) need = Math.min(need + 1, 20000); continue; }
    const [a, b, c, d] = s as [number, number, number, number], k = turn(A, a, b, c) * turn(B, a, b, c);
    if (!k || turn(A, b, c, d) * turn(B, b, c, d) !== k || turn(A, c, d, a) * turn(B, c, d, a) !== k || turn(A, d, a, b) * turn(B, d, a, b) !== k) continue; // four corners cannot change their order
    const m = homography(s.map(i => A[i]!), s.map(i => B[i]!)); if (!m) continue;
    const g = good(m, tol); if (g.length > best.length) { best = g; M = m; const w = (g.length / n) ** 4; need = Math.min(need, w > 0.9999 ? it : Math.ceil(Math.log(0.001) / Math.log(1 - w)) + it); }
  }
  if (!M || best.length < 4) return null;
  for (let i = 0; i < 10; i++) { const m = homography(best.map(i => A[i]!), best.map(i => B[i]!)); if (!m) break; const g = good(m, tol); if (g.length < best.length) break; const same = g.length === best.length; best = g; M = m; if (same && i > 1) break; }
  const k = 1 / M[8]!; return { matrix: M.map(v => v * k), used: best };
}

/** Best turn, size, stretch and shift (6 numbers) for the pairs. */
function affine(A: readonly V2[], B: readonly V2[]): number[] | null {
  let mx = 0, my = 0; for (const p of A) { mx += p[0] / A.length; my += p[1] / A.length; }
  const r: number[][] = []; for (const c of [0, 1]) { const N = new Float64Array(9), b = new Float64Array(3); A.forEach((p, i) => { const v = [p[0] - mx, p[1] - my, 1]; for (let j = 0; j < 3; j++) { b[j]! += v[j]! * B[i]![c]!; for (let k = 0; k < 3; k++) N[3 * j + k]! += v[j]! * v[k]!; } }); if (!solve(N, b, 3)) return null; r.push([b[0]!, b[1]!, b[2]! - b[0]! * mx - b[1]! * my]); }
  return [...r[0]!, ...r[1]!, 0, 0, 1];
}

/** Compare outlines (from `findSubpixelContours` or `findContours`) with one reference outline. Turn, size and place do not matter. Best first. */
export function matchOutlines(outlines: readonly (readonly Point[])[], reference: readonly Point[], o: { maxDifference?: number; scale?: readonly [number, number]; mirrored?: boolean } = {}): FoundOutline[] {
  const fn = "matchOutlines"; options(fn, o, ["maxDifference", "scale", "mirrored"]);
  const most = num(fn, "maxDifference", o.maxDifference ?? 0.015, 0, 1), flip = bool(fn, "mirrored", o.mirrored, false), range = o.scale ?? [0, Infinity];
  if (!Array.isArray(range) || range.length !== 2 || !(range[0]! >= 0 && range[0]! <= range[1]!)) fail("BAD_OPTION", `${fn}: scale must be [smallest, largest], got ${show(range)}.`);
  const R = outlineOf(fn, reference, "the reference"), out: FoundOutline[] = [];
  list(fn, outlines).forEach((r, index) => { if (!r) return; const scale = r.size / R.size; if (scale < range[0]! || scale > range[1]!) return; const c = compare(R, r, flip, most); if (c.difference <= most) out.push({ index, difference: c.difference, center: { x: r.x, y: r.y }, angle: c.angle * 180 / Math.PI, scale, mirrored: c.mirrored }); });
  return out.sort((a, b) => a.difference - b.difference);
}
function outlineOf(fn: string, p: readonly Point[], what: string): Ready { pts(fn, p, 3); return ready(p) ?? fail("BAD_POINTS", `${fn}: ${what} has no area.`); }
function list(fn: string, o: readonly (readonly Point[])[]): (Ready | null)[] { if (!Array.isArray(o)) fail("BAD_POINTS", `${fn}: needs a list of outlines, got ${show(o)}. Pass contours.map(c => c.points).`); return o.map(p => { pts(fn, p, 1); return p.length < 3 ? null : ready(p); }); }

/**
 * Sort outlines into kinds without any reference: things of the same shape and size go together. Use it to count mixed parts. The largest group comes first.
 * `sizeTolerance`: how much the sizes in one group may differ (default 0.1). `sameSize: false` puts large and small ones of one shape together.
 */
export function groupOutlines(outlines: readonly (readonly Point[])[], o: { maxDifference?: number; sizeTolerance?: number; sameSize?: boolean; mirrored?: boolean } = {}): { count: number; members: number[]; example: number }[] {
  const fn = "groupOutlines"; options(fn, o, ["maxDifference", "sizeTolerance", "sameSize", "mirrored"]);
  const most = num(fn, "maxDifference", o.maxDifference ?? 0.015, 0, 1), st = num(fn, "sizeTolerance", o.sizeTolerance ?? 0.1, 0, 1), same = bool(fn, "sameSize", o.sameSize, true), flip = bool(fn, "mirrored", o.mirrored, true);
  const R = list(fn, outlines), G: { example: number; members: number[] }[] = [];
  R.forEach((r, i) => {
    if (!r) return; let best: (typeof G)[number] | undefined, least = most;
    for (const g of G) { for (const m of g.members.slice(0, 4)) { const e = R[m]!; if (same && Math.abs(Math.log(r.size / e.size)) > st) continue; const d = compare(e, r, flip, least).difference; if (d <= least) { least = d; best = g; } } }
    if (best) best.members.push(i); else G.push({ example: i, members: [i] });
  });
  return G.map(g => ({ count: g.members.length, members: g.members, example: g.example })).sort((a, b) => b.count - a.count);
}

export class Features {
  readonly #x: { memory: WebAssembly.Memory; place(n: number): number; detect(...a: number[]): number; match(...a: number[]): void };
  /** @internal use `loadFeatures()` */
  constructor(x: WebAssembly.Exports) { this.#x = x as never; }

  /** Find marks. `max`: how many of the strongest to keep (default 2000). `contrast`: lower finds weaker ones (default 0.03). Keep the result when you search the same picture often. */
  detect(image: ImageLike, o: { max?: number; contrast?: number } = {}): Marks { options("detect", o, ["max", "contrast"]); return this.#detect(image, o, 800); }
  #detect(image: ImageLike, o: { max?: number; contrast?: number }, twice: number): Marks {
    const fn = "detect", s = source(fn, image); const max = int(fn, "max", o.max ?? 2000, 1, 20000), con = num(fn, "contrast", o.contrast ?? 0.03, 0.001, 1);
    // Large photos are worked on at half (a third, ...) of their size, small ones at double size.
    const k = Math.max(1, Math.round(Math.max(s.w, s.h) / 1400)), w = Math.floor(s.w / k), h = Math.floor(s.h / k), none = (): Marks => ({ width: s.w, height: s.h, count: 0, points: new Float32Array(0), descriptors: new Uint8Array(0) });
    if (w < 12 || h < 12) return none();
    const x = this.#x, out = x.place(w * h + 32) >>> 0, big = () => fail("OUT_OF_MEMORY", `${fn}: this image needs more working memory than is available. Use a smaller image.`); if (!out) big();
    const g = new Uint8Array(x.memory.buffer, out, w * h), n2 = 1 / (k * k);
    for (let y = 0; y < h; y++) for (let i = 0; i < w; i++) { let v = 0; for (let b = 0; b < k; b++) for (let a = 0, p = ((y * k + b) * s.w + i * k) * s.c; a < k; a++, p += s.c) v += s.c === 4 ? (77 * s.d[p]! + 150 * s.d[p + 1]! + 29 * s.d[p + 2]!) / 256 : s.d[p]!; g[y * w + i] = v * n2 + 0.5; }
    const res = out + w * h + 8 & ~7, n = x.detect(out, w, h, +(Math.max(w, h) <= twice), max, con, res); if (n < 0) big();
    const m = x.memory.buffer as ArrayBuffer, [K, D] = new Uint32Array(m, res, 2) as unknown as [number, number], f = new Float32Array(m, K, 10 * n), points = new Float32Array(4 * n);
    for (let i = 0; i < n; i++) { points[4 * i] = (f[10 * i]! + 0.5) * k - 0.5; points[4 * i + 1] = (f[10 * i + 1]! + 0.5) * k - 0.5; points[4 * i + 2] = f[10 * i + 2]! * k; points[4 * i + 3] = f[10 * i + 3]!; }
    return { width: s.w, height: s.h, count: n, points, descriptors: new Uint8Array(m.slice(D, D + 128 * n)) };
  }

  #pairs(a: Marks, b: Marks, ratio: number): [number, number][] { // for each mark of a, the one of b it looks like
    if (!a.count || !b.count) return [];
    const x = this.#x, sizes = [128 * a.count, 128 * b.count, 12 * b.count, 12 * a.count], total = sizes.reduce((p, q) => p + q + 16, 0), p0 = x.place(total) >>> 0; if (!p0) fail("OUT_OF_MEMORY", "match: too many marks for the working memory.");
    let e = p0; const [A, B, P, O] = sizes.map(n => { const q = e; e += n + 15 & ~15; return q; }) as [number, number, number, number], h = new Uint8Array(x.memory.buffer);
    h.set(a.descriptors, A); h.set(b.descriptors, B); const f = new Float32Array(x.memory.buffer, P, 3 * b.count); for (let i = 0; i < b.count; i++) { f[3 * i] = b.points[4 * i]!; f[3 * i + 1] = b.points[4 * i + 1]!; f[3 * i + 2] = b.points[4 * i + 2]!; }
    x.match(A, a.count, B, b.count, P, O); const o = new Int32Array(x.memory.buffer, O, 3 * a.count), r: [number, number][] = [];
    for (let i = 0; i < a.count; i++) if (o[3 * i]! >= 0 && o[3 * i + 1]! < ratio * ratio * o[3 * i + 2]! && o[3 * i + 1]! < 110000) r.push([i, o[3 * i]!]);
    return r;
  }

  /** Pairs of marks that look alike in two pictures. `ratio`: smaller = stricter (default 0.8). Some pairs are always wrong: pass them to `fitPerspective`. */
  match(from: Marks, to: Marks, o: { ratio?: number } = {}): Match[] {
    const fn = "match"; options(fn, o, ["ratio"]); const r = num(fn, "ratio", o.ratio ?? 0.8, 0.1, 1), at = (m: Marks, i: number) => ({ x: m.points[4 * i]!, y: m.points[4 * i + 1]! }); for (const m of [from, to]) marks(fn, m);
    return this.#pairs(from, to, r).map(([i, j]) => ({ from: at(from, i), to: at(to, j) }));
  }

  /**
   * Find a printed, flat thing (label, logo, page, package) in a photo, at any turn and size, also several times.
   * `reference`: a picture of only that thing, seen straight on. Plain parts without a printed pattern: use `matchOutlines` or `groupOutlines`.
   * `minScore`: 0 to 1, lower also accepts things that are mostly covered (default 0.65). Things that share most of their design can still be mixed up.
   */
  findObjects(image: ImageLike, reference: ImageLike, o: { max?: number; minScore?: number } = {}): FoundObject[] {
    const fn = "findObjects", s = source(fn, image), r = source(fn, reference); options(fn, o, ["max", "minScore"]); const max = int(fn, "max", o.max ?? 100, 1, 10000), least = num(fn, "minScore", o.minScore ?? 0.65, 0, 1);
    let S = this.detect(image, { max: 6000 }), R = this.detect(reference, { max: 1500 }); if (R.count < 200) { S = this.#detect(image, { max: 10000, contrast: 0.012 }, 1400); R = this.#detect(reference, { max: 1500, contrast: 0.012 }, 1400); } // few clear marks: take faint ones too
    const out: FoundObject[] = [], rw = r.w, rh = r.h; let live = this.#pairs(S, R, 0.85);
    const at = (m: Marks, i: number): V2 => [m.points[4 * i]!, m.points[4 * i + 1]!], C: V2[] = [[-0.5, -0.5], [rw - 0.5, -0.5], [rw - 0.5, rh - 0.5], [-0.5, rh - 0.5]], size = Math.max(rw, rh);
    const tried = new Set<number>();
    while (out.length < max && live.length >= 4) {
      // Every pair alone says where the thing would be (its place, size and turn). Take the one that most others agree with.
      let best: [number, number][] = [];
      const L = live.length, Sx = new Float64Array(L), Sy = new Float64Array(L), Rx = new Float64Array(L), Ry = new Float64Array(L); live.forEach(([i, j], k) => { [Sx[k], Sy[k]] = at(S, i); [Rx[k], Ry[k]] = at(R, j); });
      const step = Math.max(1, Math.floor(L / 700));
      for (let h = 0; h < L; h += step) {
        const [i, j] = live[h]!; if (tried.has(i)) continue; const k = S.points[4 * i + 2]! / R.points[4 * j + 2]!, t = S.points[4 * i + 3]! - R.points[4 * j + 3]!, c = k * Math.cos(t), q = k * Math.sin(t), X = Sx[h]!, Y = Sy[h]!, U = Rx[h]!, V = Ry[h]!, tol = Math.max(4, 0.12 * size * k), t2 = tol * tol; let n = 0;
        for (let z = 0; z < L; z++) { const u = Rx[z]! - U, v = Ry[z]! - V, dx = X + c * u - q * v - Sx[z]!, dy = Y + q * u + c * v - Sy[z]!; if (dx * dx + dy * dy < t2) n++; }
        if (n > best.length) { best = live.filter((_, z) => { const u = Rx[z]! - U, v = Ry[z]! - V; return Math.hypot(X + c * u - q * v - Sx[z]!, Y + q * u + c * v - Sy[z]!) < tol; }); }
      }
      if (best.length < 4) break;
      let M: number[] | null = null, use = best, scale = 1;
      for (let it = 0; it < 12; it++) {
        const A = use.map(p => at(R, p[1])), B = use.map(p => at(S, p[0])), next: number[] | null = it < 3 || use.length < 8 ? affine(A, B) : homography(A, B); if (!next) break; M = next.map(v => v / next[8]!);
        scale = Math.sqrt(Math.abs(area(C.map(p => app(M!, p[0], p[1]))) / (rw * rh))); const tol = Math.max(2.5, size * scale * [0.08, 0.05, 0.03, 0.02][Math.min(it, 3)]! * (it > 5 ? 0.5 : 1));
        use = live.filter(p => { const a = at(R, p[1]), b = at(S, p[0]), q = app(M!, a[0], a[1]); return Math.hypot(q[0] - b[0], q[1] - b[1]) < tol; }); if (use.length < 4) { M = null; break; }
      }
      const spots = new Set(use.map(p => R.points[4 * p[1]]!.toFixed(0) + "," + R.points[4 * p[1] + 1]!.toFixed(0))).size, q = M && C.map(p => app(M!, p[0], p[1])); let score = 0;
      if (M && q && spots >= 4 && sane(q, C.map(p => M![6]! * p[0] + M![7]! * p[1] + 1))) score = alike(s, r, M);
      if (score >= least && (spots > 5 || score >= 0.85)) {
        const [a, b, c, d] = q as [V2, V2, V2, V2], P = (p: V2): Point => ({ x: p[0], y: p[1] }), m = app(M!, (rw - 1) / 2, (rh - 1) / 2);
        if (!out.some(f => Math.hypot(f.center.x - m[0], f.center.y - m[1]) < 0.35 * Math.min(rw, rh) * Math.min(f.scale, scale))) out.push({ corners: [P(a), P(b), P(c), P(d)], center: P(m), angle: Math.atan2(b[1] + c[1] - a[1] - d[1], b[0] + c[0] - a[0] - d[0]) * 180 / Math.PI, scale, matrix: M!, score, matches: spots });
        const wide = 0.06 * size * scale + 3; live = live.filter(p => { const a = at(R, p[1]), b = at(S, p[0]), q = app(M!, a[0], a[1]); return Math.hypot(q[0] - b[0], q[1] - b[1]) > wide; });
      } else for (const p of best) tried.add(p[0]);
    }
    return out.sort((a, b) => b.score - a.score);
  }

  /** The 3x3 matrix that lays `image` over `reference` (two photos of the same flat scene). Use it with `warpPerspective`, for example before `difference`. null when they do not show the same. */
  align(image: ImageLike, reference: ImageLike): { matrix: number[]; matches: number } | null {
    const a = this.detect(image, { max: 3000 }), b = this.detect(reference, { max: 3000 }), m = this.match(a, b, { ratio: 0.8 }); if (m.length < 8) return null;
    const f = fitPerspective(m, { tolerance: Math.max(2, Math.max(b.width, b.height) / 500) }); if (!f || f.used.length < 12) return null;
    const c = [[0, 0], [a.width, 0], [a.width, a.height], [0, a.height]].map(p => app(f.matrix, p[0]!, p[1]!)); return sane(c, [1]) ? { matrix: f.matrix, matches: f.used.length } : null;
  }
}
function marks(fn: string, m: Marks): void { if (!m || !(m.points instanceof Float32Array) || !(m.descriptors instanceof Uint8Array) || m.points.length !== 4 * m.count || m.descriptors.length !== 128 * m.count) fail("BAD_OPTION", `${fn}: needs marks from detect(image).`); }
const area = (q: readonly V2[]) => { let a = 0; q.forEach((p, i) => { const n = q[(i + 1) % q.length]!; a += p[0] * n[1] - n[0] * p[1]; }); return a / 2; };
/** Four corners that a flat thing can really have in a photo. */
function sane(q: readonly V2[], w: readonly number[]): boolean {
  if (w.some(v => !(v > 0)) || q.some(p => !Number.isFinite(p[0] + p[1]))) return false;
  const side: number[] = []; for (let i = 0; i < 4; i++) { const a = q[i]!, b = q[(i + 1) % 4]!, c = q[(i + 2) % 4]!; if ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) <= 0) return false; side.push(Math.hypot(b[0] - a[0], b[1] - a[1])); }
  return Math.min(...side) > 6 && side[0]! < 4 * side[2]! && side[2]! < 4 * side[0]! && side[1]! < 4 * side[3]! && side[3]! < 4 * side[1]!;
}
type Src = ReturnType<typeof source>;
/** Lay the photo over the reference and compare small squares: the share of the reference's patterned squares that look the same. */
function alike(s: Src, r: Src, m: number[]): number {
  const T = 10, B = 10, W = T * B, lum = (i: Src, x: number, y: number, k: number) => { // mean of a k x k area
    let v = 0, n = 0; const f = Math.max(1, Math.round(k)); for (let b = 0; b < f; b++) for (let a = 0; a < f; a++) { const X = Math.round(x + a - (f - 1) / 2), Y = Math.round(y + b - (f - 1) / 2); if (X < 0 || Y < 0 || X >= i.w || Y >= i.h) continue; const p = (Y * i.w + X) * i.c; v += i.c === 4 ? 0.299 * i.d[p]! + 0.587 * i.d[p + 1]! + 0.114 * i.d[p + 2]! : i.d[p]!; n++; } return n ? v / n : NaN; };
  const scale = Math.sqrt(Math.abs(area([[0, 0], [r.w, 0], [r.w, r.h], [0, r.h]].map(p => app(m, p[0]!, p[1]!))) / (r.w * r.h))), kr = Math.min(9, Math.max(r.w / W, r.h / W, 1 / scale)), ks = Math.min(9, kr * scale), R = new Float64Array(W * W), S = new Float64Array(W * W);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { const u = (x + 0.5) * r.w / W - 0.5, v = (y + 0.5) * r.h / W - 0.5, p = app(m, u, v); R[y * W + x] = lum(r, u, v, kr); S[y * W + x] = lum(s, p[0], p[1], ks); }
  let mean = 0, all = 0; for (const v of R) mean += v / R.length; for (const v of R) all += (v - mean) ** 2 / R.length;
  let n = 0, ok = 0;
  for (let j = 0; j < B; j++) for (let i = 0; i < B; i++) { let a = 0, b = 0, aa = 0, bb = 0, ab = 0; for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) { const p = (j * T + y) * W + i * T + x, u = R[p]!, v = S[p]!; a += u; b += v; aa += u * u; bb += v * v; ab += u * v; } const N = T * T, va = aa / N - (a / N) ** 2, vb = bb / N - (b / N) ** 2; if (va < 0.1 * all + 4) continue; n++; if ((ab / N - a * b / N / N) / Math.sqrt(va * vb) > 0.55) ok++; }
  return n ? ok / n : 0;
}

/** Load the part that finds things again. Call it once and keep the result. */
export async function loadFeatures(): Promise<Features> {
  return new Features((await WebAssembly.instantiate(Uint8Array.from(atob(featuresBase64), c => c.charCodeAt(0)))).instance.exports);
}

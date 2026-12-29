// Follows one thing. A filter learns what tells the thing from its surroundings (correlation filter on edge directions,
// after Henriques et al. 2015, written from the paper), so plain things with a clear outline work too.
import type { Rect } from "./base.js";
export interface Plane { d: Uint8Array; w: number; h: number; k: number }
const N = 32, NN = N * N, CELL = 4, S = N * CELL, C = 10, { hypot, max, min, floor } = Math;
const COS = Float64Array.from({ length: N }, (_, i) => Math.cos(2 * Math.PI * i / N)), SIN = Float64Array.from({ length: N }, (_, i) => Math.sin(2 * Math.PI * i / N)), REV = Uint8Array.from({ length: N }, (_, i) => { let r = 0; for (let b = 1, v = i; b < N; b <<= 1, v >>= 1) r = r << 1 | v & 1; return r; });
/** 2D Fourier transform of 32 x 32 numbers in place. */
function fft(re: Float64Array, im: Float64Array, back = false): void {
  const line = (o: number, st: number) => {
    for (let i = 0; i < N; i++) { const j = REV[i]!; if (j > i) { const a = o + i * st, b = o + j * st; let t = re[a]!; re[a] = re[b]!; re[b] = t; t = im[a]!; im[a] = im[b]!; im[b] = t; } }
    for (let n = 2; n <= N; n <<= 1) { const h = n >> 1, s = N / n; for (let i = 0; i < N; i += n) for (let k = 0; k < h; k++) { const c = COS[k * s]!, z = back ? SIN[k * s]! : -SIN[k * s]!, a = o + (i + k) * st, b = a + h * st, x = re[b]! * c - im[b]! * z, y = re[b]! * z + im[b]! * c; re[b] = re[a]! - x; im[b] = im[a]! - y; re[a]! += x; im[a]! += y; } }
  };
  for (let i = 0; i < N; i++) line(i * N, 1); for (let i = 0; i < N; i++) line(i, N);
  if (back) for (let i = 0; i < NN; i++) { re[i]! /= NN; im[i]! /= NN; }
}
const HANN: Float64Array = Float64Array.from({ length: NN }, (_, i) => (0.5 - 0.5 * Math.cos(2 * Math.PI * (i % N + 0.5) / N)) * (0.5 - 0.5 * Math.cos(2 * Math.PI * (floor(i / N) + 0.5) / N)));
type Spec = Float64Array[]; // re, im of each channel
const g = new Float32Array((S + 2) * (S + 2));

/** Edge directions and brightness around a middle point. ww, wh: size of the area in pixels. */
function look(p: Plane, cx: number, cy: number, ww: number, wh: number, mask: Float64Array = HANN): Spec {
  const W = S + 2, sx = ww * p.k / S, sy = wh * p.k / S, x0 = (cx + 0.5) * p.k - 0.5 - (S / 2 + 0.5) * sx, y0 = (cy + 0.5) * p.k - 0.5 - (S / 2 + 0.5) * sy; let mean = 0;
  for (let j = 0; j < W; j++) { const v = min(p.h - 1.001, max(0, y0 + j * sy)), b = floor(v), f = v - b; for (let i = 0; i < W; i++) { const u = min(p.w - 1.001, max(0, x0 + i * sx)), a = floor(u), e = u - a, q = b * p.w + a, z = (p.d[q]! * (1 - e) + p.d[q + 1]! * e) * (1 - f) + (p.d[q + p.w]! * (1 - e) + p.d[q + p.w + 1]! * e) * f; g[j * W + i] = z; mean += z; } }
  mean /= W * W; const H = Array.from({ length: C }, () => new Float64Array(NN)), out: Spec = [];
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const q = (j + 1) * W + i + 1, dx = g[q + 1]! - g[q - 1]!, dy = g[q + W]! - g[q - W]!, m = hypot(dx, dy), t = (Math.atan2(dy, dx) / Math.PI * 9 + 18) % 9, a = floor(t), f = t - a; H[9]![(j >> 2) * N + (i >> 2)]! += (g[q]! - mean) / 16 / 128;
    if (m < 1e-6) continue; const u = (i + 0.5) / CELL - 0.5, v = (j + 0.5) / CELL - 0.5, U = floor(u), V = floor(v), fu = u - U, fv = v - V;
    for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) { const X = U + x, Y = V + y; if (X < 0 || Y < 0 || X >= N || Y >= N) continue; const w = m * (x ? fu : 1 - fu) * (y ? fv : 1 - fv), c = Y * N + X; H[a % 9]![c]! += w * (1 - f); H[(a + 1) % 9]![c]! += w * f; }
  }
  // Compare each cell with its neighbourhood: bright and dark light give the same numbers.
  const E = new Float64Array(NN); for (let c = 0; c < NN; c++) for (let k = 0; k < 9; k++) E[c]! += H[k]![c]! ** 2;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let e = 0, n = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if (x + a >= 0 && x + a < N && y + b >= 0 && y + b < N) { e += E[(y + b) * N + x + a]!; n++; } const k = 1 / Math.sqrt(e / n * 4 + 1600); for (let i = 0; i < 9; i++) H[i]![y * N + x] = min(0.3, H[i]![y * N + x]! * k); }
  for (const h of H) { let m = 0; for (const v of h) m += v / NN; for (let i = 0; i < NN; i++) h[i] = (h[i]! - m) * mask[i]!; const im = new Float64Array(NN); fft(h, im); out.push(h, im); }
  return out;
}

export class Filter {
  #x: Spec; #ar: Float64Array; #ai: Float64Array; #first: Spec; #far: Float64Array; #fai: Float64Array; readonly #y: Float64Array; readonly #mask: Float64Array;
  constructor(p: Plane, cx: number, cy: number, w: number, h: number, bw: number, bh: number) {
    const s = 0.1 * Math.sqrt(bw / w * bh / h) * N, y = new Float64Array(NN), im = new Float64Array(NN); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = i > N / 2 ? i - N : i, b = j > N / 2 ? j - N : j; y[j * N + i] = Math.exp(-(a * a + b * b) / (2 * s * s)); }
    fft(y, im); this.#y = y;
    // What the filter learns from: the thing and its outline, hardly the things behind it.
    const soft = (d: number) => max(0.1, min(1, 1 - (d - 1) / 3)), hx = bw / w * N / 2, hy = bh / h * N / 2; this.#mask = HANN.map((v, i) => Math.sqrt(v) * soft(Math.abs(i % N + 0.5 - N / 2) - hx) * soft(Math.abs(floor(i / N) + 0.5 - N / 2) - hy)); this.#x = look(p, cx, cy, w, h, this.#mask); [this.#ar, this.#ai] = this.#solve(this.#x); this.#first = this.#x; this.#far = this.#ar; this.#fai = this.#ai;
  }
  #solve(x: Spec): [Float64Array, Float64Array] { const r = new Float64Array(NN); for (let i = 0; i < NN; i++) { let e = 0; for (const v of x) e += v[i]! * v[i]!; r[i] = this.#y[i]! / (e / (NN * C) + 1e-4); } return [r, new Float64Array(NN)]; }
  /** Where the thing is inside the area: shift in pixels and how sure. `old`: use what it looked like at the start. */
  find(p: Plane, cx: number, cy: number, w: number, h: number, old = false): { dx: number; dy: number; peak: number } {
    const z = look(p, cx, cy, w, h), x = old ? this.#first : this.#x, ar = old ? this.#far : this.#ar, ai = old ? this.#fai : this.#ai, re = new Float64Array(NN), im = new Float64Array(NN);
    for (let i = 0; i < NN; i++) { let a = 0, b = 0; for (let c = 0; c < 2 * C; c += 2) { const xr = x[c]![i]!, xi = x[c + 1]![i]!, zr = z[c]![i]!, zi = z[c + 1]![i]!; a += zr * xr + zi * xi; b += zi * xr - zr * xi; } a /= NN * C; b /= NN * C; re[i] = a * ar[i]! - b * ai[i]!; im[i] = a * ai[i]! + b * ar[i]!; }
    fft(re, im, true); let at = 0; for (let i = 1; i < NN; i++) if (re[i]! > re[at]!) at = i;
    const X = at % N, Y = floor(at / N), v = (a: number, b: number) => re[((b + N) % N) * N + (a + N) % N]!, top = re[at]!, part = (l: number, r: number) => { const d = l - 2 * top + r; return d < 0 ? min(0.5, max(-0.5, 0.5 * (l - r) / d)) : 0; };
    const sx = X + part(v(X - 1, Y), v(X + 1, Y)), sy = Y + part(v(X, Y - 1), v(X, Y + 1)); return { dx: (sx > N / 2 ? sx - N : sx) * w / N, dy: (sy > N / 2 ? sy - N : sy) * h / N, peak: top };
  }
  learn(p: Plane, cx: number, cy: number, w: number, h: number, rate: number): void {
    const z = look(p, cx, cy, w, h, this.#mask), [r, i] = this.#solve(z), mix = (a: Float64Array, b: Float64Array) => a.map((v, k) => v * (1 - rate) + b[k]! * rate); this.#x = this.#x.map((v, k) => mix(v, z[k]!)); this.#ar = mix(this.#ar, r); this.#ai = mix(this.#ai, i);
  }
}
export const areaOf = (b: Rect): [number, number] => { const m = Math.sqrt(b.width * b.height), a = 1.3 * m; return [b.width + a, b.height + a]; };

const T = 20, PW = 100;
export interface Looks { v: Float64Array; mean: number; sd: number }
/** The thing itself, 20 x 20. */
export function looks(p: Plane, b: Rect): Looks {
  const v = new Float64Array(T * T), kx = b.width * p.k / T, ky = b.height * p.k / T; let mean = 0, sd = 0;
  for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) { let s = 0; for (const e of [0.25, 0.75]) for (const f of [0.25, 0.75]) { const x = min(p.w - 1.001, max(0, b.x * p.k + (i + e) * kx - 0.5)), y = min(p.h - 1.001, max(0, b.y * p.k + (j + f) * ky - 0.5)), a = floor(x), c = floor(y), g = x - a, h = y - c, q = c * p.w + a; s += (p.d[q]! * (1 - g) + p.d[q + 1]! * g) * (1 - h) + (p.d[q + p.w]! * (1 - g) + p.d[q + p.w + 1]! * g) * h; } v[j * T + i] = s / 4; mean += s / 4 / (T * T); }
  for (const x of v) sd += (x - mean) ** 2 / (T * T); return { v, mean, sd: Math.sqrt(sd) };
}
/** How alike two looks are, 0 to 1: by the pattern when there is one, by brightness and evenness when it is plain. */
export function alike(a: Looks, b: Looks): number {
  let c = 0; for (let i = 0; i < T * T; i++) c += (a.v[i]! - a.mean) * (b.v[i]! - b.mean) / (T * T); const n = a.sd * b.sd > 1e-3 ? c / (a.sd * b.sd) : 0, w = a.sd ** 2 / (a.sd ** 2 + PW), r = Math.log((b.mean + 10) / (a.mean + 10)), d = (b.sd - a.sd) / max(8, a.sd);
  return max(0, w * n + (1 - w) * Math.exp(-((r / 0.35) ** 2) - (d / 1.2) ** 2));
}

// The mathematics of lenses: no images here. Lens = [fx, fy, cx, cy, k1, k2, p1, p2, k3].
import { homography, solve, type V2 } from "./fit.js";
export type V3 = [number, number, number];
/** Where a thing is, seen from the camera (x to the right, y down, z away from the camera). */
export interface Pose {
  /** 3x3 matrix, row by row: turns a point on the thing into the directions of the camera. */
  rotation: number[];
  /** Where the point (0, 0) of the thing is. */
  position: { x: number; y: number; z: number };
  /** How far the thing is tilted away from facing the camera, in degrees. */
  tilt: number;
  /** Typical distance (RMS, in pixels) between the points given and where this pose puts them. */
  error: number;
}

export function distort(l: number[], x: number, y: number): V2 {
  const r = x * x + y * y, q = 1 + r * (l[4]! + r * (l[5]! + r * l[8]!)), p1 = l[6]!, p2 = l[7]!;
  return [(x * q + 2 * p1 * x * y + p2 * (r + 2 * x * x)) * l[0]! + l[2]!, (y * q + p1 * (r + 2 * y * y) + 2 * p2 * x * y) * l[1]! + l[3]!];
}
/** Largest radius up to which the formula still grows outward. Beyond it the picture would fold back on itself. */
export function reach(l: number[]): number {
  const g = (r: number) => { const s = r * r; return 1 + s * (3 * l[4]! + s * (5 * l[5]! + s * 7 * l[8]!)); };
  for (let r = 0; r < 20; r += 0.01) if (g(r + 0.01) <= 0) { let a = r, b = r + 0.01; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (g(m) > 0) a = m; else b = m; } return a; }
  return 1e6;
}
/** Partial derivatives of the bent position (before fx, fy). */
function slope(l: number[], x: number, y: number): [number, number, number, number] {
  const r = x * x + y * y, q = 1 + r * (l[4]! + r * (l[5]! + r * l[8]!)), g = 2 * (l[4]! + r * (2 * l[5]! + r * 3 * l[8]!)), p1 = l[6]!, p2 = l[7]!, c = x * y * g + 2 * p1 * x + 2 * p2 * y;
  return [q + x * x * g + 2 * p1 * y + 6 * p2 * x, c, c, q + y * y * g + 6 * p1 * y + 2 * p2 * x];
}
/** From a pixel to the direction (x/z, y/z). null outside what the lens can describe. */
export function undistortOne(l: number[], far: number, u: number, v: number): V2 | null {
  const X = (u - l[2]!) / l[0]!, Y = (v - l[3]!) / l[1]!, n = Math.hypot(X, Y), at = (r: number) => r * (1 + r * r * (l[4]! + r * r * (l[5]! + r * r * l[8]!)));
  if (!n) { /* the middle */ }
  // Start on the radius alone (always works), then let Newton's method add the small sideways part.
  let a = 0, b = Math.min(far, Math.max(1, n)); while (b < far && at(b) < n) b = Math.min(far, 2 * b);
  for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (at(m) < n) a = m; else b = m; }
  let x = n ? X * b / n : 0, y = n ? Y * b / n : 0;
  for (let i = 0; i < 30; i++) {
    const d = distort(l, x, y), e = (d[0] - u) / l[0]!, f = (d[1] - v) / l[1]!, [p, q, r, s] = slope(l, x, y), det = p * s - q * r;
    if (Math.abs(e) + Math.abs(f) < 1e-13) break;
    if (!(Math.abs(det) > 1e-9)) return null;
    x -= (s * e - q * f) / det; y -= (p * f - r * e) / det;
  }
  const d = distort(l, x, y);
  return Math.hypot(d[0] - u, d[1] - v) < 1e-6 * l[0]! / 100 + 1e-8 && Math.hypot(x, y) <= far * 1.0001 ? [x, y] : null;
}

export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = (a: V3): V3 => { const n = Math.hypot(...a); return [a[0] / n, a[1] / n, a[2] / n]; };
export const mul = (a: number[], b: number[]) => { const r: number[] = []; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r.push(a[3 * i]! * b[j]! + a[3 * i + 1]! * b[3 + j]! + a[3 * i + 2]! * b[6 + j]!); return r; };
export function turn(w: ArrayLike<number>, o = 0): number[] { // a small turn about axis w, angle |w|
  const a = w[o]!, b = w[o + 1]!, c = w[o + 2]!, t2 = a * a + b * b + c * c, t = Math.sqrt(t2), s = t < 1e-9 ? 1 : Math.sin(t) / t, k = t < 1e-6 ? 0.5 : (1 - Math.cos(t)) / t2;
  return [1 - k * (b * b + c * c), k * a * b - s * c, k * a * c + s * b, k * a * b + s * c, 1 - k * (a * a + c * c), k * b * c - s * a, k * a * c - s * b, k * b * c + s * a, 1 - k * (a * a + b * b)];
}
interface View { object: readonly V2[]; image: readonly V2[] }
interface RT { R: number[]; t: V3 }

/** Turn and place from the matrix that maps the flat thing to directions (x/z, y/z). */
function fromPlane(H: number[]): RT {
  let a: V3 = [H[0]!, H[3]!, H[6]!], b: V3 = [H[1]!, H[4]!, H[7]!], t: V3 = [H[2]!, H[5]!, H[8]!];
  const s = (t[2] < 0 ? -1 : 1) / Math.sqrt(Math.hypot(...a) * Math.hypot(...b)); t = [t[0] * s, t[1] * s, t[2] * s];
  a = unit([a[0] * s, a[1] * s, a[2] * s]); b = unit([b[0] * s, b[1] * s, b[2] * s]);
  // share the error between the two directions so that they stand at right angles
  const p = unit([a[0] + b[0], a[1] + b[1], a[2] + b[2]]), n = unit(cross(a, b)), q = cross(n, p), k = Math.SQRT1_2;
  const x: V3 = [(p[0] - q[0]) * k, (p[1] - q[1]) * k, (p[2] - q[2]) * k], y: V3 = [(p[0] + q[0]) * k, (p[1] + q[1]) * k, (p[2] + q[2]) * k];
  return { R: [x[0], y[0], n[0], x[1], y[1], n[1], x[2], y[2], n[2]], t };
}

/** Error of one view, and (when `J` is given) how each number changes it: 9 for the lens, 3 for the turn, 3 for the place. */
function residuals(l: number[], v: View, p: RT, e: Float64Array, J?: Float64Array): number {
  const { R, t } = p; let sum = 0;
  for (let i = 0; i < v.object.length; i++) {
    const [a, b] = v.object[i]!, X = R[0]! * a + R[1]! * b, Y = R[3]! * a + R[4]! * b, Z = R[6]! * a + R[7]! * b, z = Z + t[2];
    if (!(z > 1e-12)) return Infinity;
    const x = (X + t[0]) / z, y = (Y + t[1]) / z, d = distort(l, x, y), eu = d[0] - v.image[i]![0], ev = d[1] - v.image[i]![1];
    e[2 * i] = eu; e[2 * i + 1] = ev; sum += eu * eu + ev * ev;
    if (!J) continue;
    const r = x * x + y * y, fx = l[0]!, fy = l[1]!, [xx, xy, yx, yy] = slope(l, x, y), o = 30 * i, put = (k: number, u: number, w: number) => { J[o + k] = u; J[o + 15 + k] = w; };
    put(0, (d[0] - l[2]!) / fx, 0); put(1, 0, (d[1] - l[3]!) / fy); put(2, 1, 0); put(3, 0, 1);
    put(4, fx * x * r, fy * y * r); put(5, fx * x * r * r, fy * y * r * r); put(6, fx * 2 * x * y, fy * (r + 2 * y * y)); put(7, fx * (r + 2 * x * x), fy * 2 * x * y); put(8, fx * x * r * r * r, fy * y * r * r * r);
    const at = (k: number, dX: number, dY: number, dZ: number) => { const dx = (dX - x * dZ) / z, dy = (dY - y * dZ) / z; put(k, fx * (xx * dx + xy * dy), fy * (yx * dx + yy * dy)); };
    at(9, 0, -Z, Y); at(10, Z, 0, -X); at(11, -Y, X, 0); at(12, 1, 0, 0); at(13, 0, 1, 0); at(14, 0, 0, 1);
  }
  return sum;
}

/** Levenberg-Marquardt: change the lens numbers listed in `free` and all places until the errors are smallest. */
function refine(l0: number[], views: readonly View[], start: RT[], free: number[]) {
  const F = free.length, n = F + 6 * views.length, big = Math.max(...views.map(v => v.object.length)), e = new Float64Array(2 * big), J = new Float64Array(30 * big);
  let l = l0.slice(), P = start, lam = 1e-3, A = new Float64Array(0), b = new Float64Array(0);
  const cost = (l: number[], P: RT[]) => { let s = 0; views.forEach((v, i) => { s += residuals(l, v, P[i]!, e); }); return s; };
  const build = () => {
    A = new Float64Array(n * n); b = new Float64Array(n);
    views.forEach((v, i) => { residuals(l, v, P[i]!, e, J); const own = F + 6 * i, idx = [...free, 9, 10, 11, 12, 13, 14], at = idx.map((_, k) => k < F ? k : own + k - F), m = idx.length;
      for (let r = 0; r < 2 * v.object.length; r++) { const o = 15 * r, w = e[r]!; for (let p = 0; p < m; p++) { const j = J[o + idx[p]!]!; if (!j) continue; b[at[p]!]! -= j * w; const row = at[p]! * n; for (let q = 0; q <= p; q++) A[row + at[q]!]! += j * J[o + idx[q]!]!; } } });
  };
  let now = cost(l, P); if (!Number.isFinite(now)) return null;
  for (let it = 0, fresh = true; it < 200; it++) {
    if (fresh) build();
    const M = A.slice(), d = b.slice(); for (let i = 0; i < n; i++) M[i * n + i]! *= 1 + lam;
    if (!solve(M, d, n)) { lam *= 10; fresh = false; if (lam > 1e12) break; continue; }
    const l2 = l.slice(); free.forEach((k, i) => { l2[k]! += d[i]!; });
    const P2 = P.map((p, i) => { const o = F + 6 * i; return { R: mul(turn(d, o), p.R), t: [p.t[0] + d[o + 3]!, p.t[1] + d[o + 4]!, p.t[2] + d[o + 5]!] as V3 }; });
    const next = l2[0]! > 0 && l2[1]! > 0 ? cost(l2, P2) : Infinity;
    if (next < now) { const gain = (now - next) / now; l = l2; P = P2; now = next; lam = Math.max(lam / 10, 1e-12); fresh = true; if (gain < 1e-13) break; }
    else { if (next - now <= now * 1e-14 && lam < 1) break; lam *= 10; fresh = false; if (lam > 1e12) break; }
  }
  return { l, P, sum: now, A: () => { build(); return A; }, n };
}
function pose(p: RT, error: number): Pose { return { rotation: p.R, position: { x: p.t[0], y: p.t[1], z: p.t[2] }, tilt: Math.acos(Math.min(1, Math.abs(p.R[8]!))) * 180 / Math.PI, error }; }

export function planePose(l: number[], object: readonly V2[], image: readonly V2[]): Pose | null {
  const far = reach(l), dir: V2[] = []; for (const p of image) { const q = undistortOne(l, far, p[0], p[1]); if (!q) return null; dir.push(q); }
  const H = homography(object, dir); if (!H) return null;
  const v = { object, image }, first = refine(l, [v], [fromPlane(H)], []); if (!first) return null;
  // A flat thing seen from far away fits almost as well when tilted the other way: try that too and keep the better one.
  const p = first.P[0]!, mid: V2 = [0, 0]; for (const q of object) { mid[0] += q[0] / object.length; mid[1] += q[1] / object.length; }
  const R = p.R, c: V3 = [R[0]! * mid[0] + R[1]! * mid[1] + p.t[0], R[3]! * mid[0] + R[4]! * mid[1] + p.t[1], R[6]! * mid[0] + R[7]! * mid[1] + p.t[2]], s = unit(c), nz: V3 = [R[2]!, R[5]!, R[8]!], k = 2 * (s[0] * nz[0] + s[1] * nz[1] + s[2] * nz[2]);
  const to: V3 = [k * s[0] - nz[0], k * s[1] - nz[1], k * s[2] - nz[2]], ax = cross(nz, to), sin = Math.hypot(...ax), ang = Math.atan2(sin, nz[0] * to[0] + nz[1] * to[1] + nz[2] * to[2]);
  let best = first;
  if (sin > 1e-6) { const R2 = mul(turn(ax.map(a => a * ang / sin)), R), t2: V3 = [c[0] - R2[0]! * mid[0] - R2[1]! * mid[1], c[1] - R2[3]! * mid[0] - R2[4]! * mid[1], c[2] - R2[6]! * mid[0] - R2[7]! * mid[1]], o = refine(l, [v], [{ R: R2, t: t2 }], []); if (o && o.sum < best.sum) best = o; }
  return pose(best.P[0]!, Math.sqrt(best.sum / object.length));
}

export function calibrateViews(views: readonly View[], w: number, h: number, terms: number) {
  const cx = (w - 1) / 2, cy = (h - 1) / 2, Hs = views.map(v => homography(v.object, v.image.map(p => [p[0] - cx, p[1] - cy] as V2))); if (Hs.some(x => !x)) return null;
  // The two directions of the board are at right angles and equally long: two equations for 1/fx^2 and 1/fy^2 from each photo.
  let a = 0, b = 0, c = 0, d = 0, e = 0;
  for (const H of Hs as number[][]) {
    const s = 1 / Math.hypot(H[0]!, H[3]!) / 1, t = 1 / Math.hypot(H[1]!, H[4]!), g = [H[0]! * s, H[3]! * s, H[6]! * s], k = [H[1]! * t, H[4]! * t, H[7]! * t], r = [(H[0]! ** 2 - H[1]! ** 2) * s * t, (H[3]! ** 2 - H[4]! ** 2) * s * t, (H[6]! ** 2 - H[7]! ** 2) * s * t];
    for (const [p, q, m] of [[g[0]! * k[0]!, g[1]! * k[1]!, g[2]! * k[2]!], r] as number[][]) { a += p! * p!; b += p! * q!; c += q! * q!; d -= p! * m!; e -= q! * m!; }
  }
  const det = a * c - b * b, one = (d + e) / (a + 2 * b + c), guess: number[][] = [], size = Math.max(w, h);
  if (det > 0) { const u = (c * d - b * e) / det, v = (a * e - b * d) / det; if (u > 0 && v > 0) guess.push([1 / Math.sqrt(u), 1 / Math.sqrt(v)]); }
  if (one > 0) guess.push([1 / Math.sqrt(one), 1 / Math.sqrt(one)]);
  guess.push([size, size], [size * 0.6, size * 0.6], [size * 2, size * 2]);
  let best: NonNullable<ReturnType<typeof refine>> | null = null;
  const free = terms === 3 ? [0, 1, 2, 3, 4, 5, 6, 7, 8] : [0, 1, 2, 3, 4, 5, 6, 7];
  for (const [fx, fy] of guess as V2[]) {
    if (!(fx > size / 20 && fy > size / 20 && fx < size * 100 && fy < size * 100)) continue;
    const l = [fx, fy, cx, cy, 0, 0, 0, 0, 0], P = (Hs as number[][]).map(H => fromPlane([H[0]! / fx, H[1]! / fx, H[2]! / fx, H[3]! / fy, H[4]! / fy, H[5]! / fy, H[6]!, H[7]!, H[8]!]));
    const soft = refine(l, views, P, [0, 1, 4]), r = soft && refine(soft.l, views, soft.P, free);
    if (r && (!best || r.sum < best.sum * (1 - 1e-9))) best = r;
    if (best && guess.length > 3 && best === r) break; // the first guess came from the photos themselves
  }
  if (!best) return null;
  const count = views.reduce((s, v) => s + v.object.length, 0), e1 = new Float64Array(2 * Math.max(...views.map(v => v.object.length)));
  const errors = views.map((v, i) => Math.sqrt(residuals(best.l, v, best.P[i]!, e1) / v.object.length));
  const noise = best.sum / Math.max(1, 2 * count - best.n), sure = [0, 1].map(k => { const A = best.A().slice(), b = new Float64Array(best.n); b[k] = 1; return solve(A, b, best.n) ? Math.sqrt(noise * b[k]!) / best.l[k]! * 100 : Infinity; });
  return { lens: best.l, error: Math.sqrt(best.sum / count), errors, poses: best.P.map((p, i) => pose(p, errors[i]!)), focal: Math.max(...sure) };
}

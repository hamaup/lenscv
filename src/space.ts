// The mathematics of several cameras: no images here. A place is X_camera = R X + t. Directions are (x/z, y/z).
import { cross, mul, turn, unit, type V3 } from "./lens.js";
import { homography, solve, type V2 } from "./fit.js";
export interface RT { R: number[]; t: V3 }
export const apply = (p: RT, X: ArrayLike<number>): V3 => { const { R, t } = p, a = X[0]!, b = X[1]!, c = X[2]!; return [R[0]! * a + R[1]! * b + R[2]! * c + t[0], R[3]! * a + R[4]! * b + R[5]! * c + t[1], R[6]! * a + R[7]! * b + R[8]! * c + t[2]]; };
export const flip = (R: number[]): number[] => [R[0]!, R[3]!, R[6]!, R[1]!, R[4]!, R[7]!, R[2]!, R[5]!, R[8]!];
export const centre = (p: RT): V3 => { const [x, y, z] = p.t, R = p.R; return [-(R[0]! * x + R[3]! * y + R[6]! * z), -(R[1]! * x + R[4]! * y + R[7]! * z), -(R[2]! * x + R[5]! * y + R[8]! * z)]; };
export const dot = (a: ArrayLike<number>, b: ArrayLike<number>): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
export function random(seed = 7): (n: number) => number { return n => { seed = Math.imul(seed ^ seed >>> 15, 1 | seed); seed ^= seed + Math.imul(seed ^ seed >>> 7, 61 | seed); return ((seed ^ seed >>> 14) >>> 0) % n; }; }
export function pick(rnd: (n: number) => number, n: number, k: number): number[] { const r: number[] = []; while (r.length < k) { const i = rnd(n); if (!r.includes(i)) r.push(i); } return r; }

/** Real roots of c[0] + c[1] x + ... between the turning points, found one degree at a time. */
export function roots(c: number[]): number[] {
  let n = c.length - 1; const big = Math.max(...c.map(Math.abs)); while (n > 0 && Math.abs(c[n]!) <= big * 1e-14) n--; if (n < 1) return []; if (n === 1) return [-c[0]! / c[1]!];
  const f = (x: number) => { let v = 0; for (let i = n; i >= 0; i--) v = v * x + c[i]!; return v; }, turnings = roots(Array.from({ length: n }, (_, i) => c[i + 1]! * (i + 1)));
  let R = 0; for (let i = 0; i < n; i++) R = Math.max(R, Math.abs(c[i]! / c[n]!) ** (1 / (n - i))); R = 2 * R + 1e-9; const at = [-R, ...turnings.filter(x => x > -R && x < R), R], out: number[] = [];
  for (let i = 0; i + 1 < at.length; i++) { let a = at[i]!, b = at[i + 1]!, u = f(a); const v = f(b); if (u === 0) { out.push(a); continue; } if (u > 0 === v > 0) continue; for (let k = 0; k < 80; k++) { const m = (a + b) / 2; if (m <= a || m >= b) break; const w = f(m); if (w > 0 === u > 0) { a = m; u = w; } else b = m; } out.push((a + b) / 2); }
  return out;
}

/** Eigenvectors of a symmetric n x n matrix (Jacobi), smallest eigenvalue first. */
export function eigen(A: number[], n: number): { value: number; vector: number[] }[] {
  const a = A.slice(), v = new Array<number>(n * n).fill(0); for (let i = 0; i < n; i++) v[i * n + i] = 1;
  for (let s = 0; s < 60; s++) { let off = 0, all = 0; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const q = a[i * n + j]! ** 2; all += q; if (i !== j) off += q; } if (off <= all * 1e-30) break;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) { const x = a[p * n + q]!; if (Math.abs(x) < 1e-300) continue; const h = (a[q * n + q]! - a[p * n + p]!) / (2 * x), t = (h < 0 ? -1 : 1) / (Math.abs(h) + Math.sqrt(h * h + 1)), c = 1 / Math.sqrt(t * t + 1), z = t * c;
      for (let k = 0; k < n; k++) { const i = a[k * n + p]!, j = a[k * n + q]!; a[k * n + p] = c * i - z * j; a[k * n + q] = z * i + c * j; } for (let k = 0; k < n; k++) { const i = a[p * n + k]!, j = a[q * n + k]!; a[p * n + k] = c * i - z * j; a[q * n + k] = z * i + c * j; }
      for (let k = 0; k < n; k++) { const i = v[k * n + p]!, j = v[k * n + q]!; v[k * n + p] = c * i - z * j; v[k * n + q] = z * i + c * j; } } }
  return Array.from({ length: n }, (_, i) => ({ value: a[i * n + i]!, vector: Array.from({ length: n }, (_, k) => v[k * n + i]!) })).sort((x, y) => x.value - y.value);
}

/** Levenberg-Marquardt with slopes found by trying. `f` writes the errors; Infinity-like values are refused. */
export function minimize(x0: number[], m: number, f: (x: number[], e: Float64Array) => boolean, step: (i: number) => number, rounds = 60): { x: number[]; sum: number; A: Float64Array } | null {
  const n = x0.length, e = new Float64Array(m), g = new Float64Array(m), h = new Float64Array(m), J = new Float64Array(m * n), A = new Float64Array(n * n), b = new Float64Array(n), sq = (v: Float64Array) => { let s = 0; for (const x of v) s += x * x; return s; };
  let x = x0.slice(); if (!f(x, e)) return null; let now = sq(e), lam = 1e-4, fresh = true;
  const build = () => { for (let i = 0; i < n; i++) { const d = step(i), y = x.slice(); y[i]! += d; const p = f(y, g); y[i]! -= 2 * d; const q = f(y, h); for (let k = 0; k < m; k++) J[k * n + i] = p && q ? (g[k]! - h[k]!) / (2 * d) : p ? (g[k]! - e[k]!) / d : 0; } A.fill(0); b.fill(0); for (let k = 0; k < m; k++) for (let i = 0; i < n; i++) { const j = J[k * n + i]!; if (!j) continue; b[i]! -= j * e[k]!; for (let l = 0; l <= i; l++) A[i * n + l]! += j * J[k * n + l]!; } };
  for (let r = 0; r < rounds; r++) {
    if (fresh) build(); const M = A.slice(), d = b.slice(); for (let i = 0; i < n; i++) M[i * n + i] = M[i * n + i]! * (1 + lam) + 1e-300; if (!solve(M, d, n)) { lam *= 10; fresh = false; if (lam > 1e10) break; continue; }
    const y = x.map((v, i) => v + d[i]!); if (f(y, g) && sq(g) < now) { const s = sq(g), gain = (now - s) / now; x = y; now = s; e.set(g); lam = Math.max(lam / 10, 1e-12); fresh = true; if (gain < 1e-12) break; } else { lam *= 10; fresh = false; if (lam > 1e10) break; }
  }
  if (fresh) build(); return { x, sum: now, A };
}

// ---- where a camera is, from known points ----
/** All places for three known points X seen in directions d (unit vectors): Grunert's equations. */
function threePoints(X: readonly V3[], d: readonly V3[]): RT[] {
  const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], a2 = dot(sub(X[1]!, X[2]!), sub(X[1]!, X[2]!)), b2 = dot(sub(X[0]!, X[2]!), sub(X[0]!, X[2]!)), c2 = dot(sub(X[0]!, X[1]!), sub(X[0]!, X[1]!)); if (!(Math.min(a2, b2, c2) > 0)) return [];
  const ca = dot(d[1]!, d[2]!), cb = dot(d[0]!, d[2]!), cg = dot(d[0]!, d[1]!), p = (a2 - c2) / b2, q = (a2 + c2) / b2, r = (b2 - c2) / b2, s = (b2 - a2) / b2;
  const A = [(1 + p) ** 2 - 4 * a2 / b2 * cg * cg, 4 * (-p * (1 + p) * cb + 2 * a2 / b2 * cg * cg * cb - (1 - q) * ca * cg), 2 * (p * p - 1 + 2 * p * p * cb * cb + 2 * r * ca * ca - 4 * q * ca * cb * cg + 2 * s * cg * cg), 4 * (p * (1 - p) * cb - (1 - q) * ca * cg + 2 * c2 / b2 * ca * ca * cb), (p - 1) ** 2 - 4 * c2 / b2 * ca * ca], out: RT[] = [];
  for (const v of roots(A)) { if (!(v > 0)) continue; const k = 2 * (cg - v * ca); if (Math.abs(k) < 1e-9) continue; const u = ((p - 1) * v * v - 2 * p * cb * v + 1 + p) / k; if (!(u > 0)) continue; const s1 = Math.sqrt(b2 / (1 + v * v - 2 * v * cb)); if (!Number.isFinite(s1)) continue;
    const Y = [s1, u * s1, v * s1].map((z, i) => d[i]!.map(w => w * z) as V3), f = frame(Y), g = frame(X); if (!f || !g) continue; const R = mul(f, flip(g)), m = apply({ R, t: [0, 0, 0] }, X[0]!); out.push({ R, t: [Y[0]![0] - m[0], Y[0]![1] - m[1], Y[0]![2] - m[2]] }); }
  return out;
  function frame(P: readonly V3[]): number[] | null { const e = unit(sub(P[1]!, P[0]!)), n = cross(e, sub(P[2]!, P[0]!)); if (!(Math.hypot(...n) > 1e-9 * Math.sqrt(b2))) return null; const w = unit(n), o = cross(w, e); return [e[0], o[0], w[0], e[1], o[1], w[1], e[2], o[2], w[2]]; }
}
export const seen = (p: RT, X: ArrayLike<number>): V2 | null => { const c = apply(p, X); return c[2] > 1e-9 ? [c[0] / c[2], c[1] / c[2]] : null; };
const moved = (p: RT, x: readonly number[], o = 0): RT => ({ R: mul(turn(x, o), p.R), t: [p.t[0] + x[o + 3]!, p.t[1] + x[o + 4]!, p.t[2] + x[o + 5]!] });

/** `tol` in directions (pixels / focal length). `project`: from a direction to the photo, for the last, exact step. */
export function placeCamera(X: readonly V3[], d: readonly V2[], uv: readonly V2[], tol: number, project: (x: number, y: number) => V2): { place: RT; used: boolean[]; sum: number; A: Float64Array } | null {
  const n = X.length, rnd = random(), D = d.map(q => unit([q[0], q[1], 1])); let best: RT | null = null, low = Infinity; const t2 = tol * tol;
  const cost = (p: RT, stop: number) => { let s = 0; for (let i = 0; i < n; i++) { const q = seen(p, X[i]!); s += q ? Math.min(t2, (q[0] - d[i]![0]) ** 2 + (q[1] - d[i]![1]) ** 2) : t2; if (s > stop) break; } return s; };
  const list = (p: RT, k = 1) => X.map((x, i) => { const q = seen(p, x); return !!q && (q[0] - d[i]![0]) ** 2 + (q[1] - d[i]![1]) ** 2 <= t2 * k; });
  const fit = (p: RT, on: boolean[]) => { const id = on.flatMap((v, i) => v ? [i] : []); if (id.length < 3) return null; const z = Math.max(1e-9, Math.abs(p.t[2])); return minimize([0, 0, 0, 0, 0, 0], 2 * id.length, (x, e) => { const c = moved(p, x); return id.every((i, k) => { const q = seen(c, X[i]!); if (!q) return false; const w = project(q[0], q[1]); e[2 * k] = w[0] - uv[i]![0]; e[2 * k + 1] = w[1] - uv[i]![1]; return true; }); }, i => i < 3 ? 1e-6 : z * 1e-6); };
  let need = 500; for (let k = 0; k < need; k++) { const s = n > 4 ? pick(rnd, n, 3) : [k % 4, (k + 1) % 4, (k + 2) % 4]; if (n <= 4 && k >= 4) break; for (const p of threePoints(s.map(i => X[i]!), s.map(i => D[i]!))) { const c = cost(p, low); if (c < low) { low = c; best = p; const g = Math.max(0.05, list(p).filter(Boolean).length / n); need = Math.min(500, Math.max(30, Math.ceil(Math.log(1e-4) / Math.log(1 - g ** 3 + 1e-12)))); } } }
  if (!best) return null; let used = list(best), r = fit(best, used);
  for (let k = 0; k < 4 && r; k++) { best = moved(best, r.x); const next = list(best); if (next.every((v, i) => v === used[i])) break; used = next; r = fit(best, used); if (r && k === 3) best = moved(best, r.x); }
  return r && used.filter(Boolean).length >= Math.min(n, 4) ? { place: best, used, sum: r.sum, A: r.A } : null;
}

// ---- how two cameras stand to each other, from points seen in both ----
const M20 = (() => { const l: [number, number, number][] = [[3, 0, 0], [0, 3, 0], [2, 1, 0], [1, 2, 0], [2, 0, 1], [2, 0, 0], [0, 2, 1], [0, 2, 0], [1, 1, 1], [1, 1, 0], [1, 0, 2], [1, 0, 1], [1, 0, 0], [0, 1, 2], [0, 1, 1], [0, 1, 0], [0, 0, 3], [0, 0, 2], [0, 0, 1], [0, 0, 0]], at = new Map(l.map((m, i) => [m.join(), i])); return { l, times: l.map(a => l.map(b => at.get([a[0] + b[0], a[1] + b[1], a[2] + b[2]].join()) ?? -1)) }; })();
type Poly = Float64Array;
const times = (a: Poly, b: Poly, o = new Float64Array(20), k = 1): Poly => { for (let i = 0; i < 20; i++) if (a[i]) for (let j = 0; j < 20; j++) if (b[j]) o[M20.times[i]![j]!]! += k * a[i]! * b[j]!; return o; };
/** Nister's five point method: every essential matrix that fits five pairs of directions. */
function fivePoints(a: readonly V2[], b: readonly V2[]): number[][] {
  // the 4 directions that all five rows leave free
  const N = new Array<number>(81).fill(0); a.forEach((p, i) => { const q = b[i]!, r = [q[0] * p[0], q[0] * p[1], q[0], q[1] * p[0], q[1] * p[1], q[1], p[0], p[1], 1]; for (let j = 0; j < 9; j++) for (let k = 0; k < 9; k++) N[9 * j + k]! += r[j]! * r[k]!; });
  const F = eigen(N, 9).slice(0, 4).map(e => e.vector), E: Poly[] = Array.from({ length: 9 }, (_, i) => { const p = new Float64Array(20); p[12] = F[0]![i]!; p[15] = F[1]![i]!; p[18] = F[2]![i]!; p[19] = F[3]![i]!; return p; });
  const G: Poly[] = [], S: Poly[] = []; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { const p = new Float64Array(20); for (let k = 0; k < 3; k++) times(E[3 * i + k]!, E[3 * j + k]!, p); S.push(p); } const tr = S[0]!.map((v, i) => v + S[4]![i]! + S[8]![i]!);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { const p = new Float64Array(20); for (let k = 0; k < 3; k++) times(S[3 * i + k]!, E[3 * k + j]!, p, 2); times(tr, E[3 * i + j]!, p, -1); G.push(p); }
  const det = new Float64Array(20); for (const [i, j, k, s] of [[0, 4, 8, 1], [1, 5, 6, 1], [2, 3, 7, 1], [2, 4, 6, -1], [1, 3, 8, -1], [0, 5, 7, -1]] as const) times(times(E[i]!, E[j]!), E[k]!, det, s); G.push(det);
  for (let c = 0; c < 10; c++) { let p = c; for (let r = c + 1; r < 10; r++) if (Math.abs(G[r]![c]!) > Math.abs(G[p]![c]!)) p = r; if (!(Math.abs(G[p]![c]!) > 1e-14)) return []; [G[c], G[p]] = [G[p]!, G[c]!]; const g = G[c]!, k = 1 / g[c]!; for (let i = c; i < 20; i++) g[i]! *= k; for (let r = 0; r < 10; r++) { if (r === c) continue; const q = G[r]!, z = q[c]!; if (z) for (let i = c; i < 20; i++) q[i]! -= z * g[i]!; } }
  const B = [[4, 5], [6, 7], [8, 9]].map(([i, j]) => { const e = G[i!]!, f = G[j!]!; return [[e[12]!, e[11]! - f[12]!, e[10]! - f[11]!, -f[10]!], [e[15]!, e[14]! - f[15]!, e[13]! - f[14]!, -f[13]!], [e[19]!, e[18]! - f[19]!, e[17]! - f[18]!, e[16]! - f[17]!, -f[16]!]]; });
  const pm = (a: number[], b: number[]) => { const o = new Array<number>(a.length + b.length - 1).fill(0); a.forEach((x, i) => b.forEach((y, j) => { o[i + j]! += x * y; })); return o; }, poly = new Array<number>(11).fill(0);
  for (const [i, j, k, s] of [[0, 1, 2, 1], [1, 2, 0, 1], [2, 0, 1, 1], [0, 2, 1, -1], [2, 1, 0, -1], [1, 0, 2, -1]] as const) pm(pm(B[0]![i]!, B[1]![j]!), B[2]![k]!).forEach((v, q) => { poly[q]! += s * v; });
  return roots(poly).flatMap(z => { const v = B.map(r => r.map(p => p.reduceRight((s, c) => s * z + c, 0)) as V3), c = [cross(v[0]!, v[1]!), cross(v[0]!, v[2]!), cross(v[1]!, v[2]!)].sort((p, q) => Math.abs(q[2]) - Math.abs(p[2]))[0]!; if (!c[2]) return []; const x = c[0] / c[2], y = c[1] / c[2]; return [F[0]!.map((f, i) => f * x + F[1]![i]! * y + F[2]![i]! * z + F[3]![i]!)]; });
}
/** Distance from the line on which a point must lie (Sampson), squared. */
function off(E: ArrayLike<number>, p: V2, q: V2): number { const [x, y] = p, [u, v] = q, a = E[0]! * x + E[1]! * y + E[2]!, b = E[3]! * x + E[4]! * y + E[5]!, c = E[6]! * x + E[7]! * y + E[8]!, d = E[0]! * u + E[3]! * v + E[6]!, e = E[1]! * u + E[4]! * v + E[7]!, s = u * a + v * b + c; return s / Math.sqrt(a * a + b * b + d * d + e * e + 1e-300); }
const essential = (p: RT): number[] => { const [x, y, z] = p.t; return mul([0, -z, y, z, 0, -x, -y, x, 0], p.R); };
function split(E: number[]): RT[] { // the four places an essential matrix can stand for
  const r: V3[] = [[E[0]!, E[3]!, E[6]!], [E[1]!, E[4]!, E[7]!], [E[2]!, E[5]!, E[8]!]], c = [cross(r[0]!, r[1]!), cross(r[0]!, r[2]!), cross(r[1]!, r[2]!)].sort((a, b) => dot(b, b) - dot(a, a))[0]!, t = unit(c), k = Math.sqrt(2 / E.reduce((s, v) => s + v * v, 0)), e = E.map(v => v * k), out: RT[] = [];
  for (const s of [1, -1]) { const T = [0, -t[2], t[1], t[2], 0, -t[0], -t[1], t[0], 0].map(v => v * s), m = mul(T, e), cof = (() => { const a: V3 = [e[0]!, e[1]!, e[2]!], b: V3 = [e[3]!, e[4]!, e[5]!], d: V3 = [e[6]!, e[7]!, e[8]!]; return [...cross(b, d), ...cross(d, a), ...cross(a, b)]; })(), R = cof.map((v, i) => v - m[i]!); out.push({ R, t }, { R, t: [-t[0], -t[1], -t[2]] }); }
  return out;
}
/** The places that the matrix between two pictures of one flat thing can stand for (Ma, Soatto, Kosecka, Sastry). */
function fromFlat(H: number[], seen: readonly V2[]): RT[] {
  const s = eigen(mul(flip(H), H), 3), k = 1 / Math.sqrt(s[1]!.value), h = H.map(v => v * k), l3 = s[0]!.value * k * k, l1 = s[2]!.value * k * k, v3 = s[0]!.vector as V3, v2 = s[1]!.vector as V3, v1 = s[2]!.vector as V3; if (l1 - l3 < 1e-9) return [];
  const front = seen.reduce((c, p) => c + Math.sign(h[6]! * p[0] + h[7]! * p[1] + h[8]!), 0) < 0 ? -1 : 1, G = h.map(v => v * front), go = (v: V3): V3 => apply({ R: G, t: [0, 0, 0] }, v);
  return [1, -1].flatMap(z => { const a = Math.sqrt(Math.max(0, 1 - l3)), b = z * Math.sqrt(Math.max(0, l1 - 1)), q = Math.sqrt(l1 - l3), u = [0, 1, 2].map(i => (a * v1[i]! + b * v3[i]!) / q) as V3, N = cross(v2, u), x = go(v2), y = go(u), w = cross(x, y), R = mul([x[0], y[0], w[0], x[1], y[1], w[1], x[2], y[2], w[2]], [...v2, ...u, ...N]), t = apply({ R: G.map((v, i) => v - R[i]!), t: [0, 0, 0] }, N), g = Math.hypot(...t) * (seen.reduce((c, p) => c + Math.sign(N[0] * p[0] + N[1] * p[1] + N[2]), 0) < 0 ? -1 : 1);
    return Math.abs(seen.reduce((c, p) => c + Math.sign(N[0] * p[0] + N[1] * p[1] + N[2]), 0)) > 0.9 * seen.length && g ? [{ R, t: [t[0] / g, t[1] / g, t[2] / g] as V3 }] : []; });
}
/** Closest point of two sight lines: distances along both. */
export function depths(p: RT, a: V2, b: V2): [number, number] { const u = apply({ R: p.R, t: [0, 0, 0] }, [a[0], a[1], 1]), v: V3 = [b[0], b[1], 1], uu = dot(u, u), vv = dot(v, v), uv = dot(u, v), ut = dot(u, p.t), vt = dot(v, p.t), d = uu * vv - uv * uv; return [(uv * vt - vv * ut) / d, (uu * vt - uv * ut) / d]; }

export function twoCameras(a: readonly V2[], b: readonly V2[], tol: number): { place: RT; used: boolean[]; sum: number; parallax: number; second: number; flat: RT[] | null } | null {
  const n = a.length, rnd = random(3), t2 = tol * tol; let best: number[] | null = null, low = Infinity, need = 1000;
  const cost = (E: number[], stop: number) => { let s = 0; for (let i = 0; i < n; i++) { const d = off(E, a[i]!, b[i]!); s += Math.min(t2, d * d); if (s > stop) break; } return s; };
  for (let k = 0; k < need; k++) { const s = pick(rnd, n, 5); for (const E of fivePoints(s.map(i => a[i]!), s.map(i => b[i]!))) { const c = cost(E, low); if (c < low) { low = c; best = E; let g = 0; for (let i = 0; i < n; i++) if (off(E, a[i]!, b[i]!) ** 2 <= t2) g++; need = Math.min(1000, Math.max(20, Math.ceil(Math.log(1e-4) / Math.log(1 - (g / n) ** 5 + 1e-12)))); } } }
  if (!best) return null;
  const front = (p: RT, on: boolean[]) => { let c = 0; for (let i = 0; i < n; i++) if (on[i]) { const [u, v] = depths(p, a[i]!, b[i]!); if (u > 0 && v > 0) c++; } return c; }, list = (E: number[]) => a.map((p, i) => off(E, p, b[i]!) ** 2 <= t2);
  let used = list(best); const four = split(best).map(p => ({ p, c: front(p, used) })).sort((x, y) => y.c - x.c); let p = four[0]!.p; const second = four[1]!.c / Math.max(1, four[0]!.c); let sum = 0;
  const better = (q: RT): { q: RT; sum: number } | null => { let on = list(essential(q)), sum = 0; for (let k = 0; k < 5; k++) { // turn (3) and direction (2, sideways to t) that make the distances smallest
    const id = on.flatMap((v, i) => v ? [i] : []); if (id.length < 6) return null; const t = q.t, h = unit(cross(t, Math.abs(t[0]) < 0.7 ? [1, 0, 0] : [0, 1, 0])), g = cross(t, h), at = (x: readonly number[]): RT => ({ R: mul(turn(x), q.R), t: unit([t[0] + x[3]! * h[0] + x[4]! * g[0], t[1] + x[3]! * h[1] + x[4]! * g[1], t[2] + x[3]! * h[2] + x[4]! * g[2]]) });
    const r = minimize([0, 0, 0, 0, 0], id.length, (x, e) => { const E = essential(at(x)); id.forEach((i, j) => { const d = off(E, a[i]!, b[i]!) / tol; e[j] = d / Math.sqrt(1 + d * d); }); return true; }, () => 1e-6, 30); if (!r) return null; q = at(r.x); const next = list(essential(q)), same = next.every((v, i) => v === on[i]); on = next; const E = essential(q); sum = 0; for (let i = 0; i < n; i++) if (on[i]) sum += off(E, a[i]!, b[i]!) ** 2; if (same) break;
  } used = on; return { q, sum }; };
  let r = better(p); if (!r) return null; let flat: RT[] | null = null;
  // Points on one flat thing: two places of the camera always fit. Work out both.
  const id = used.flatMap((v, i) => v ? [i] : []), of = (s: readonly number[]) => homography(s.map(i => a[i]!), s.map(i => b[i]!)), near = (H: number[]) => id.filter(i => { const [x, y] = a[i]!, w = H[6]! * x + H[7]! * y + H[8]!; return Math.hypot((H[0]! * x + H[1]! * y + H[2]!) / w - b[i]![0], (H[3]! * x + H[4]! * y + H[5]!) / w - b[i]![1]) < 1.5 * tol; });
  let on: number[] = []; for (let k = 0; k < 40 && on.length < 0.95 * id.length; k++) { const h = of(pick(rnd, id.length, 4).map(i => id[i]!)); if (!h) continue; let g = near(h); if (g.length > 5) { const f = of(g); if (f) g = near(f); } if (g.length > on.length) on = g; }
  const H = on.length > 0.85 * id.length ? of(on) : null;
  if (H) { const keep = used, q = fromFlat(H, on.map(i => a[i]!)).map(better).filter(v => !!v).sort((x, y) => x.sum - y.sum); if (q.length) { r = q[0]!; better(r.q); flat = q.slice(1).filter(o => Math.hypot(...o.q.t.map((v, i) => v - q[0]!.q.t[i]!)) > 0.02 || Math.hypot(...o.q.R.map((v, i) => v - q[0]!.q.R[i]!)) > 0.01).map(o => o.q); } else { used = keep; flat = []; } }
  p = r.q; sum = r.sum;
  used = used.map((v, i) => { if (!v) return false; const [x, y] = depths(p, a[i]!, b[i]!); return x > 0 && y > 0 || !Number.isFinite(x); });
  const ang = a.flatMap((q, i) => { if (!used[i]) return []; const u = unit(apply({ R: p.R, t: [0, 0, 0] }, [q[0], q[1], 1])), v = unit([b[i]![0], b[i]![1], 1]); return [Math.atan2(Math.hypot(...cross(u, v)), dot(u, v)) * 180 / Math.PI]; }).sort((x, y) => x - y);
  return ang.length >= 6 ? { place: p, used, sum, parallax: ang[ang.length >> 1]!, second, flat } : null;
}

/** The point that fits best to where all cameras see it. `d`: directions, `project`: per camera from direction to pixel. */
export function join(P: readonly RT[], d: readonly V2[], uv: readonly V2[], project: readonly ((x: number, y: number) => V2)[]): { X: V3; sum: number; A: Float64Array } | null {
  const A = new Float64Array(9), b = new Float64Array(3); P.forEach((p, i) => { const c = centre(p), u = unit(apply({ R: flip(p.R), t: [0, 0, 0] }, [d[i]![0], d[i]![1], 1])); for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) { const v = (j === k ? 1 : 0) - u[j]! * u[k]!; A[3 * j + k]! += v; b[j]! += v * c[k]!; } });
  if (!solve(A, b, 3)) return null; const s = Math.max(...P.map(p => Math.hypot(...apply(p, b)))) * 1e-6;
  const r = minimize([...b], 2 * P.length, (x, e) => P.every((p, i) => { const q = seen(p, x); if (!q) return false; const w = project[i]!(q[0], q[1]); e[2 * i] = w[0] - uv[i]![0]; e[2 * i + 1] = w[1] - uv[i]![1]; return true; }), () => s, 30);
  return r && { X: r.x as V3, sum: r.sum, A: r.A };
}

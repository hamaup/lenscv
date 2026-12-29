// Compares outlines whatever their turn, size and place.
import type { Point } from "./base.js";
const N = 96, { hypot, PI, sqrt, min } = Math;
/** An outline made ready for comparing: points at equal steps, middle at 0, area 1. */
export interface Ready { p: Float64Array; q: Float64Array; far: Float64Array; x: number; y: number; size: number }

export function ready(points: readonly Point[]): Ready | null {
  let a = 0, x = 0, y = 0; const n = points.length, o = points[0]!;
  for (let i = 0; i < n; i++) { const p = points[i]!, q = points[(i + 1) % n]!, px = p.x - o.x, py = p.y - o.y, qx = q.x - o.x, qy = q.y - o.y, c = px * qy - qx * py; a += c; x += (px + qx) * c; y += (py + qy) * c; }
  if (Math.abs(a) < 1e-9) return null;
  x = x / (3 * a) + o.x; y = y / (3 * a) + o.y; const size = sqrt(Math.abs(a) / 2), src = a > 0 ? points : points.slice().reverse(), even = (m: number) => {
    const len: number[] = [0]; for (let i = 0; i < n; i++) { const p = src[i]!, q = src[(i + 1) % n]!; len.push(len[i]! + hypot(q.x - p.x, q.y - p.y)); }
    const r = new Float64Array(2 * m); let k = 0; for (let i = 0; i < m; i++) { const t = len[n]! * i / m; while (len[k + 1]! < t) k++; const p = src[k]!, q = src[(k + 1) % n]!, d = len[k + 1]! - len[k]!, f = d ? (t - len[k]!) / d : 0; r[2 * i] = (p.x + (q.x - p.x) * f - x) / size; r[2 * i + 1] = (p.y + (q.y - p.y) * f - y) / size; }
    return r;
  };
  const p = even(N), far = new Float64Array(N); for (let i = 0; i < N; i++) far[i] = hypot(p[2 * i]!, p[2 * i + 1]!);
  return { p, q: even(2 * N), far: far.sort(), x, y, size };
}
const mirror = (r: Ready): Ready => { const f = (a: Float64Array) => { const n = a.length / 2, o = new Float64Array(a.length); for (let i = 0; i < n; i++) { o[2 * i] = -a[2 * (n - 1 - i)]!; o[2 * i + 1] = a[2 * (n - 1 - i) + 1]!; } return o; }; return { ...r, p: f(r.p), q: f(r.q) }; };

/** Mean gap between a turned outline and another one, as a fraction of sqrt(area), both ways. */
function gap(a: Ready, b: Ready, c: number, s: number, stop: number): number {
  const one = (p: Float64Array, q: Float64Array, c: number, s: number) => { let sum = 0; const n = p.length / 2, m = q.length / 2; for (let i = 0; i < n; i++) { const x = p[2 * i]! * c - p[2 * i + 1]! * s, y = p[2 * i]! * s + p[2 * i + 1]! * c; let d = Infinity, k = 0; for (let j = 0; j < m; j++) { const u = q[2 * j]! - x, v = q[2 * j + 1]! - y, w = u * u + v * v; if (w < d) { d = w; k = j; } }
    for (const o of [k + 1 === m ? 0 : k + 1, k ? k - 1 : m - 1]) { const ax = q[2 * k]!, ay = q[2 * k + 1]!, ex = q[2 * o]! - ax, ey = q[2 * o + 1]! - ay, t = ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey); if (t > 0) { const f = min(1, t); d = min(d, (ax + ex * f - x) ** 2 + (ay + ey * f - y) ** 2); } }
    sum += sqrt(d); if (sum > stop * n) return Infinity; } return sum / n; };
  const f = one(a.p, b.q, c, s); return f === Infinity ? f : Math.max(f, one(b.p, a.q, c, -s));
}
/** Smallest difference over all turns, or Infinity when it is above `limit`. `angle`: radians from a to b. */
export function compare(a: Ready, b: Ready, mirrored: boolean, limit: number): { difference: number; angle: number; mirrored: boolean } {
  let best = { difference: Infinity, angle: 0, mirrored: false }, apart = 0;
  for (let i = 0; i < N; i++) apart += Math.abs(a.far[i]! - b.far[i]!) / N; // distances from the middle do not depend on the turn
  if (apart > 2 * limit + 0.01) return best;
  for (const m of mirrored ? [false, true] : [false]) {
    const A = m ? mirror(a) : a, tries: [number, number][] = [];
    for (let s = 0; s < N; s++) { let re = 0, im = 0; for (let i = 0; i < N; i++) { const j = (i + s) % N, x = A.p[2 * i]!, y = A.p[2 * i + 1]!, u = b.p[2 * j]!, v = b.p[2 * j + 1]!; re += x * u + y * v; im += x * v - y * u; } tries.push([hypot(re, im), Math.atan2(im, re)]); }
    // the best few starts that differ in their turn
    const peak = tries.filter((t, i) => t[0] >= tries[(i + 1) % N]![0] && t[0] >= tries[(i + N - 1) % N]![0]).sort((p, q) => q[0] - p[0]).slice(0, 8);
    for (const [, t] of peak) for (let step = 0.12, at = t, it = 0; it < 7; it++, step /= 2) { let go = at; for (const d of it ? [-step, step] : [0]) { const g = gap(A, b, Math.cos(at + d), Math.sin(at + d), min(3 * limit, best.difference)); if (g < best.difference) { best = { difference: g, angle: at + d, mirrored: m }; go = at + d; } } at = go; }
  }
  if (best.difference > limit) best.difference = Infinity;
  best.angle = ((best.angle + 3 * PI) % (2 * PI)) - PI; return best;
}

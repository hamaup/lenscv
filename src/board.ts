// Finds a chessboard: places where four squares meet, then the grid they form.
import type { Point } from "./base.js";
export interface Board {
  /** Inner corners per row / per column (one less than the number of squares). */
  columns: number; rows: number;
  /** The inner corners, row by row. */
  points: Point[];
}
/** a, b: directions of the two lines through the corner (0..pi); going from a to b by a growing angle, the area is bright. */
interface Corner { x: number; y: number; a: number; b: number; power: number; used: boolean }
const { PI, abs, hypot, max, min, round } = Math, around = (d: number) => abs(d - PI * round(d / PI)); // difference of two line directions

function shrink(d: ArrayLike<number>, w: number, h: number, c: number, k: number) {
  const W = Math.floor(w / k), H = Math.floor(h / k), o = new Float32Array(W * H), f = 1 / (k * k * (c === 4 ? 256 : 1));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0; for (let j = 0; j < k; j++) for (let i = 0, p = ((y * k + j) * w + x * k) * c; i < k; i++, p += c) s += c === 4 ? 77 * d[p]! + 150 * d[p + 1]! + 29 * d[p + 2]! : d[p]!; o[y * W + x] = s * f; }
  return { g: o, w: W, h: H };
}
function smooth(g: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const r = Math.ceil(3 * sigma), k = Array.from({ length: r + 1 }, (_, i) => Math.exp(-i * i / (2 * sigma * sigma))), s = 2 * k.reduce((a, b) => a + b) - 1, t = new Float32Array(w * h), o = new Float32Array(w * h);
  k.forEach((v, i) => { k[i] = v / s; });
  for (let y = 0; y < h; y++) for (let x = 0, q = y * w; x < w; x++) { let v = g[q + x]! * k[0]!; for (let i = 1; i <= r; i++) v += k[i]! * (g[q + max(0, x - i)]! + g[q + min(w - 1, x + i)]!); t[q + x] = v; }
  for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) o[y * w + x] = t[y * w + x]! * k[0]!; for (let i = 1; i <= r; i++) { const a = max(0, y - i) * w, b = min(h - 1, y + i) * w, m = k[i]!; for (let x = 0; x < w; x++) o[y * w + x]! += m * (t[a + x]! + t[b + x]!); } }
  return o;
}

/** Corners where bright and dark areas meet like on a chessboard. */
function corners(g: Float32Array, w: number, h: number): Corner[] {
  const D = new Float32Array(w * h), E = 7; let top = 0;
  for (let y = E; y < h - E; y++) for (let x = E, p = y * w + E; x < w - E; x++, p++) {
    const c = 2 * g[p]!, xx = g[p - 1]! + g[p + 1]! - c, yy = g[p - w]! + g[p + w]! - c, xy = (g[p - w - 1]! + g[p + w + 1]! - g[p - w + 1]! - g[p + w - 1]!) / 4, d = xy * xy - xx * yy;
    if (d > 0) { D[p] = d; if (d > top) top = d; }
  }
  const out: Corner[] = [], least = max(top * 0.01, 0.05), N = 32;
  for (let y = E; y < h - E; y++) next: for (let x = E, p = y * w + E; x < w - E; x++, p++) {
    const d = D[p]!; if (d < least) continue;
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const q = D[p + j * w + i]!; if (q > d || (q === d && (j < 0 || (j === 0 && i < 0)))) continue next; }
    // top of the saddle, between pixels
    const c = 2 * g[p]!, xx = g[p - 1]! + g[p + 1]! - c, yy = g[p - w]! + g[p + w]! - c, xy = (g[p - w - 1]! + g[p + w + 1]! - g[p - w + 1]! - g[p + w - 1]!) / 4, gx = (g[p + 1]! - g[p - 1]!) / 2, gy = (g[p + w]! - g[p - w]!) / 2;
    const dx = (yy * gx - xy * gy) / d, dy = (xx * gy - xy * gx) / d; if (abs(dx) > 1.5 || abs(dy) > 1.5) continue;
    const X = x + dx, Y = y + dy, ring: number[] = []; let mean = 0;
    for (let i = 0; i < N; i++) { const t = 2 * PI * i / N, u = X + 4 * Math.cos(t), v = Y + 4 * Math.sin(t), iu = Math.floor(u), iv = Math.floor(v), a = u - iu, b = v - iv, q = iv * w + iu, s = (g[q]! * (1 - a) + g[q + 1]! * a) * (1 - b) + (g[q + w]! * (1 - a) + g[q + w + 1]! * a) * b; ring.push(s); mean += s / N; }
    // opposite sides alike, neighbouring sides different, exactly four changes around
    let same = 0, all = 0; for (let i = 0; i < N; i++) { all += abs(ring[i]! - mean); if (i < N / 2) same += abs(ring[i]! - ring[i + N / 2]!); }
    if (same > 0.45 * all) continue;
    const up: number[] = [], down: number[] = [];
    for (let i = 0; i < N; i++) { const s = ring[i]! - mean, t = ring[(i + 1) % N]! - mean; if ((s < 0) !== (t < 0)) (s < 0 ? up : down).push((i + s / (s - t)) * 2 * PI / N); }
    if (up.length !== 2 || down.length !== 2 || around(up[0]! - up[1]!) > 0.5 || around(down[0]! - down[1]!) > 0.5) continue;
    const mid = (q: number[]) => { const a = q[0]! % PI; return (a + (((q[1]! - a) % PI + 1.5 * PI) % PI - PI / 2) / 2 + PI) % PI; };
    const a = mid(up), b = mid(down); if (around(a - b) < 0.25) continue;
    out.push({ x: X, y: Y, a, b, power: d, used: false });
  }
  return out.sort((a, b) => b.power - a.power).slice(0, 3000);
}

type Grid = Map<number, Corner>; const key = (i: number, j: number) => (i + 500) * 1000 + j + 500;
/** Grow a grid from one corner. i runs along line a of the seed, j along line b. */
function grow(all: Corner[], cell: Map<number, Corner[]>, size: number, seed: Corner): Grid {
  const G: Grid = new Map([[key(0, 0), seed]]), taken = new Set([seed]), queue: [number, number][] = [[0, 0]];
  const near = (x: number, y: number, r: number, ok: (c: Corner, d: number) => number) => {
    let best: Corner | undefined, least = Infinity; const n = Math.ceil(r / size), X = Math.floor(x / size), Y = Math.floor(y / size);
    for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) for (const c of cell.get((Y + j) * 10000 + X + i) ?? []) { const d = hypot(c.x - x, c.y - y); if (d <= r && !taken.has(c)) { const v = ok(c, d); if (v < least) { least = v; best = c; } } }
    return best;
  };
  const get = (i: number, j: number) => G.get(key(i, j));
  while (queue.length) {
    const [i, j] = queue.shift()!, c = get(i, j)!;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      if (get(i + di, j + dj) || abs(i + di) > 400 || abs(j + dj) > 400) continue;
      const fits = (o: Corner) => around(o.a - c.b) + around(o.b - c.a); // bright and dark swap from one corner to the next
      const back = get(i - di, j - dj); let found: Corner | undefined;
      if (back) {
        let sx = c.x - back.x, sy = c.y - back.y; const b2 = get(i - 2 * di, j - 2 * dj); if (b2) { const k = hypot(sx, sy) / hypot(back.x - b2.x, back.y - b2.y), m = min(1.4, max(0.7, k)); sx *= m; sy *= m; }
        const step = hypot(sx, sy); found = near(c.x + sx, c.y + sy, step * 0.35, (o, d) => fits(o) < 0.7 ? d : Infinity);
      } else {
        // a neighbouring row already knows the step
        for (const [si, sj] of [[dj, di], [-dj, -di]] as const) { const p = get(i + si, j + sj), q = get(i + si + di, j + sj + dj); if (!p || !q || found) continue; const sx = q.x - p.x, sy = q.y - p.y; found = near(c.x + sx, c.y + sy, hypot(sx, sy) * 0.35, (o, d) => fits(o) < 0.7 ? d : Infinity); if (!found) break; }
        if (!found && !([[dj, di], [-dj, -di]] as const).some(([si, sj]) => get(i + si, j + sj) && get(i + si + di, j + sj + dj))) {
          const even = ((i + j) & 1) === 0, line = (di !== 0) === even ? c.a : c.b;
          let ux = Math.cos(line), uy = Math.sin(line);
          // which way along the line is +: the seed decides, others follow a known neighbour
          if (di + dj < 0) { ux = -ux; uy = -uy; }
          if (i || j) { const ref = di ? "i" : "j"; let s = 0; for (const [k, o] of G) { const kj = k % 1000 - 500, ki = Math.floor(k / 1000) - 500, n = ref === "i" ? get(ki + 1, kj) : get(ki, kj + 1); if (n) { s = ((n.x - o.x) * ux + (n.y - o.y) * uy) * (di + dj); break; } } if (s < 0) { ux = -ux; uy = -uy; } }
          found = near(c.x, c.y, size * 12, (o, d) => { const along = (o.x - c.x) * ux + (o.y - c.y) * uy, off = abs((o.x - c.x) * uy - (o.y - c.y) * ux); return along > 4 && off < 0.3 * along && fits(o) < 0.7 ? d + 2 * off : Infinity; });
        }
      }
      if (found) { G.set(key(i + di, j + dj), found); taken.add(found); queue.push([i + di, j + dj]); }
    }
  }
  return G;
}

/** The largest full rectangle after dropping the emptiest outer lines. */
function trim(G: Grid): { w: number; h: number; at: (i: number, j: number) => Corner } | null {
  let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity; for (const k of G.keys()) { const j = k % 1000 - 500, i = Math.floor(k / 1000) - 500; a = min(a, i); b = max(b, i); c = min(c, j); d = max(d, j); }
  for (;;) {
    if (b - a < 2 || d - c < 2) return null;
    let holes = 0; const miss = [0, 0, 0, 0]; for (let j = c; j <= d; j++) for (let i = a; i <= b; i++) if (!G.has(key(i, j))) { holes++; if (i === a) miss[0]!++; if (i === b) miss[1]!++; if (j === c) miss[2]!++; if (j === d) miss[3]!++; }
    if (!holes) return { w: b - a + 1, h: d - c + 1, at: (i, j) => G.get(key(a + i, c + j))! };
    const share = [miss[0]! / (d - c + 1), miss[1]! / (d - c + 1), miss[2]! / (b - a + 1), miss[3]! / (b - a + 1)], worst = share.indexOf(max(...share)); if (!share[worst]) return null; // a hole in the middle
    if (worst === 0) a++; else if (worst === 1) b--; else if (worst === 2) c++; else d--;
  }
}

/** Are the areas between the corners really squares of a chessboard: even inside, bright and dark in turn, all alike? */
function real(t: { w: number; h: number; at: (i: number, j: number) => Corner }, g: Float32Array, w: number): boolean {
  const mid: number[] = [], inner: number[] = [], spread: number[] = [];
  for (let j = 0; j < t.h - 1; j++) for (let i = 0; i < t.w - 1; i++) {
    const a = t.at(i, j), b = t.at(i + 1, j), c = t.at(i, j + 1), d = t.at(i + 1, j + 1), step = min(hypot(b.x - a.x, b.y - a.y), hypot(c.x - a.x, c.y - a.y), hypot(d.x - b.x, d.y - b.y), hypot(d.x - c.x, d.y - c.y));
    if (hypot(a.x + d.x - b.x - c.x, a.y + d.y - b.y - c.y) > 0.35 * step) return false;
    const v: number[] = []; for (const [p, q] of [[0.5, 0.5], [0.3, 0.3], [0.7, 0.3], [0.3, 0.7], [0.7, 0.7]] as const) { const x = (a.x * (1 - p) + b.x * p) * (1 - q) + (c.x * (1 - p) + d.x * p) * q, y = (a.y * (1 - p) + b.y * p) * (1 - q) + (c.y * (1 - p) + d.y * p) * q; v.push(g[round(y) * w + round(x)]!); }
    mid.push(v[0]!); inner.push(max(...v) - min(...v)); spread.push(((i + j) & 1 ? -1 : 1));
  }
  const W = t.w - 1, steps: number[] = []; mid.forEach((v, k) => { if ((k + 1) % W) steps.push((v - mid[k + 1]!) * spread[k]!); if (k + W < mid.length) steps.push((v - mid[k + W]!) * spread[k]!); });
  if (steps[0]! < 0) steps.forEach((v, i) => { steps[i] = -v; });
  const sort = (a: number[]) => a.slice().sort((x, y) => x - y), S = sort(steps), typical = S[S.length >> 1]!;
  return S[0]! > 0.25 * typical && sort(inner)[Math.floor(inner.length * 0.8)]! < 0.5 * typical;
}

/** Put a corner exactly where all edges around it point to. */
function exact(gray: (x: number, y: number) => number, w: number, h: number, p: Point, r: number): Point {
  let { x, y } = p; const s2 = 2 * (r / 2) ** 2 * 1.6;
  for (let it = 0; it < 30; it++) {
    let a = 0, b = 0, c = 0, d = 0, e = 0; const n = Math.ceil(r); if (x < n + 2 || y < n + 2 || x > w - n - 3 || y > h - n - 3) return p;
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, at = (i: number, j: number) => (gray(ix + i, iy + j) * (1 - fx) + gray(ix + i + 1, iy + j) * fx) * (1 - fy) + (gray(ix + i, iy + j + 1) * (1 - fx) + gray(ix + i + 1, iy + j + 1) * fx) * fy;
    for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) { const q = i * i + j * j; if (q > r * r) continue; const m = Math.exp(-q / s2), gx = at(i + 1, j) - at(i - 1, j), gy = at(i, j + 1) - at(i, j - 1), xx = gx * gx * m, xy = gx * gy * m, yy = gy * gy * m; a += xx; b += xy; c += yy; d += xx * i + xy * j; e += xy * i + yy * j; }
    const det = a * c - b * b; if (!(det > 1e-6 * (a + c) ** 2)) return p;
    const dx = (c * d - b * e) / det, dy = (a * e - b * d) / det; x += dx; y += dy;
    if (hypot(x - p.x, y - p.y) > r) return p;
    if (hypot(dx, dy) < 1e-3) break;
  }
  return { x, y };
}

export function boardIn(d: ArrayLike<number>, w: number, h: number, ch: number, columns?: number, rows?: number): Board | null {
  if (min(w, h) < 24) return null;
  const gray = ch === 4 ? (x: number, y: number) => { const p = 4 * (y * w + x); return 0.299 * d[p]! + 0.587 * d[p + 1]! + 0.114 * d[p + 2]!; } : (x: number, y: number) => d[y * w + x]!;
  const k0 = Math.ceil(max(w, h) / 1300), tries = [...new Set([k0, 2 * k0, max(1, Math.floor(k0 / 2))])].filter(k => min(w, h) / k >= 24);
  let best: { w: number; h: number; at: (i: number, j: number) => Corner } | null = null, scale = 1;
  for (const k of tries) {
    const s = shrink(d, w, h, ch, k), soft = smooth(s.g, s.w, s.h, 1.5), all = corners(soft, s.w, s.h), size = max(8, max(s.w, s.h) / 60), cell = new Map<number, Corner[]>();
    for (const c of all) { const q = Math.floor(c.y / size) * 10000 + Math.floor(c.x / size); (cell.get(q) ?? cell.set(q, []).get(q)!).push(c); }
    let tried = 0;
    for (const c of all) {
      if (c.used) continue; if (++tried > 200) break;
      const G = grow(all, cell, size, c); if (G.size < 9) continue; for (const o of G.values()) o.used = true;
      const t = trim(G); if (!t || !real(t, soft, s.w)) continue;
      if (columns ? !((t.w === columns && t.h === rows) || (t.w === rows && t.h === columns)) : best && best.w * best.h >= t.w * t.h) continue;
      best = t; scale = k; if (columns) break;
    }
    if (best) break;
  }
  if (!best) return null;
  // Put it the way the photo shows it: x to the right and y down, never mirrored.
  const b = best, P: Point[][] = Array.from({ length: b.h }, (_, j) => Array.from({ length: b.w }, (_, i) => { const c = b.at(i, j); return { x: (c.x + 0.5) * scale - 0.5, y: (c.y + 0.5) * scale - 0.5 }; }));
  const flip = (m: Point[][]) => m.map(r => r.slice().reverse()), across = (m: Point[][]) => m[0]!.map((_, i) => m.map(r => r[i]!)), hand = (m: Point[][]) => { const o = m[0]![0]!, i = m[0]![1]!, j = m[1]![0]!; return (i.x - o.x) * (j.y - o.y) - (i.y - o.y) * (j.x - o.x); };
  let forms: Point[][][] = [], m = P; if (hand(m) < 0) m = flip(m); for (let i = 0; i < 4; i++) { forms.push(m); m = flip(across(m)); }
  const wide = columns ?? max(b.w, b.h); forms = forms.filter(f => f[0]!.length === wide);
  forms.sort((p, q) => p[0]![0]!.x + p[0]![0]!.y - q[0]![0]!.x - q[0]![0]!.y); const f = forms[0]!;
  const points = f.flatMap((r, j) => r.map((p, i) => { let near = Infinity; for (const o of [r[i - 1], r[i + 1], f[j - 1]?.[i], f[j + 1]?.[i]]) if (o) near = min(near, hypot(o.x - p.x, o.y - p.y)); return exact(gray, w, h, p, min(20, max(2.5, near * 0.4))); }));
  return { columns: f[0]!.length, rows: f.length, points };
}

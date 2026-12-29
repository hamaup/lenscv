import type { Image, LensCV, Point } from "./index.js";
import { measureContour, minAreaRect } from "./index.js";

// White things on white paper. There is no level of darkness that separates them, only a weak edge:
// a thin line, a thin shadow, or a small step. So: collect weak edges, join them into closed outlines,
// and keep only what turns out to be a rectangle or a circle whose edge can be followed all the way round.

/** Pixels per mm on a sheet the size of A4. */
const Q = 4;
type Line = [number, number, number, number];
export interface PaleThing { points: Point[]; corners: Point[]; length: number; breadth: number; center: Point; area: number }
interface Found extends PaleThing { score: number; inside: boolean }
const median = (a: ArrayLike<number>) => { const b = Float64Array.from(a).sort(); return b[b.length >> 1] ?? 0; };
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

function blur(v: Float32Array, W: number, H: number, s: number): Float32Array {
  const R = Math.ceil(3 * s), k = Array.from({ length: R + 1 }, (_, i) => Math.exp(-(i * i) / 2 / s / s)), t = 2 * k.reduce((a, b) => a + b, 0) - 1, z = new Float32Array(v.length), o = new Float32Array(v.length), row = new Float32Array(W + 2 * R);
  // Down first, then across: both in the order of the memory.
  for (let y = 0; y < H; y++) for (let i = 0; i <= R; i++) { const f = k[i]! / t / (i ? 1 : 2); for (let j = y * W, e = j + W, a = Math.max(0, y - i) * W, b = Math.min(H - 1, y + i) * W; j < e; j++, a++, b++) o[j] = o[j]! + f * (v[a]! + v[b]!); }
  for (let y = 0; y < H; y++) { const g = y * W; for (let x = 0; x < R; x++) { row[x] = o[g]!; row[W + R + x] = o[g + W - 1]!; } row.set(o.subarray(g, g + W), R); for (let i = 0; i <= R; i++) { const f = k[i]! / t / (i ? 1 : 2); for (let x = 0; x < W; x++) z[g + x] = z[g + x]! + f * (row[x + R - i]! + row[x + R + i]!); } }
  return z;
}
function hull(points: Point[]): Point[] {
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y), half = (q: Point[]) => { const r: Point[] = []; for (const c of q) { while (r.length > 1 && (r[r.length - 1]!.x - r[r.length - 2]!.x) * (c.y - r[r.length - 2]!.y) - (r[r.length - 1]!.y - r[r.length - 2]!.y) * (c.x - r[r.length - 2]!.x) <= 0) r.pop(); r.push(c); } r.pop(); return r; };
  return [...half(p), ...half(p.reverse())];
}

/** Weak edges on the straightened sheet, at `Q` pixels per mm, and whether a long one is away from the parts already known. */
function edges(cv: LensCV, top: Image, scale: number, known: Uint8Array, Q: number) {
  const W = Math.round(top.width * Q / scale), H = Math.round(top.height * Q / scale), n = W * H, small = cv.resize(top, { width: W, height: H, method: scale >= Q ? "area" : "bilinear" }).data, z = Q / 4;
  const L = new Float32Array(n), table = Float32Array.from({ length: 256 }, (_, v) => 100 * Math.log(v + 8)); for (let i = 0; i < n; i++) L[i] = table[small[i]!]!; // steps are then per cent, in light and in shadow
  const A = blur(L, W, H, z), a = blur(A, W, H, 1.118 * z), b = blur(a, W, H, 3.162 * z), E = new Float32Array(n), some = new Float32Array(Math.ceil(n / 97)); for (let i = 0; i < n; i++) E[i] = Math.abs(a[i]! - b[i]!); for (let i = 0; i < some.length; i++) some[i] = E[i * 97]!;
  const noise = median(some) / 0.6745, low = Math.max(0.2, 2.2 * noise), high = Math.max(0.35, 4 * noise), rim = Q, image = (data: Uint8Array | Uint8ClampedArray): Image => ({ width: W, height: H, channels: 1, data: data as Uint8ClampedArray<ArrayBuffer> });
  // Weak edges that are connected to a stronger one and longer than 3 mm.
  const m = new Uint8Array(n); for (let y = rim; y < H - rim; y++) for (let x = rim; x < W - rim; x++) if (E[y * W + x]! > low) m[y * W + x] = 255;
  const { components, labels } = cv.components(image(m)), most = new Float32Array(components.length + 2), keep = new Uint8Array(components.length + 2), part = new Uint8Array(n), box = new Map<number, [number, number, number, number]>();
  for (let i = 0; i < n; i++) if (E[i]! > most[labels[i]!]!) most[labels[i]!] = E[i]!;
  for (const c of components) if (most[c.label]! > high && Math.max(c.width, c.height) > 3 * Q) keep[c.label] = 1;
  for (let i = 0; i < n; i++) m[i] = m[i] && keep[labels[i]!] ? 255 : 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (known[Math.min(top.height - 1, Math.round(y * scale / Q)) * top.width + Math.min(top.width - 1, Math.round(x * scale / Q))]) part[y * W + x] = 255;
  const wide = cv.morphology(image(part), { operation: "dilate", size: 8 * Q + 1 }).data;
  for (let i = 0; i < n; i++) if (m[i] && !wide[i]) { const l = labels[i]!, x = i % W, y = i / W | 0, b = box.get(l); if (b) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); } else box.set(l, [x, y, x, y]); }
  return { W, H, n, A, noise, rim, image, m, part, long: [...box.values()].some(b => Math.max(b[2] - b[0], b[3] - b[1]) > 12 * Q) };
}

/** `top`: the straightened sheet, gray. `scale`: its pixels per mm (of a sheet the size of A4). `known`: pixels of parts already measured. */
export function paleThings(cv: LensCV, top: Image, scale: number, known: Uint8Array): PaleThing[] {
  if (!edges(cv, top, scale, known, 2).long) return []; // a quick look first: most photos have nothing white on them
  const { W, H, n, A, noise, rim, image, m, part, long } = edges(cv, top, scale, known, Q); if (!long) return [];
  const see = (x: number, y: number) => { x = Math.max(0, Math.min(W - 1.001, x)); y = Math.max(0, Math.min(H - 1.001, y)); const i = x | 0, j = y | 0, p = x - i, q = y - j, o = j * W + i; return (A[o]! * (1 - p) + A[o + 1]! * p) * (1 - q) + (A[o + W]! * (1 - p) + A[o + W + 1]! * p) * q; };
  const mask = (labels: ArrayLike<number>, l: number, inside: number) => { const o = new Uint8Array(n); for (let i = 0; i < n; i++) o[i] = labels[i] === l ? inside : 255 - inside; return image(o); };
  const found: Found[] = [], tried: { x: number; y: number; l: number; b: number; area: number }[] = [];

  /** Search each side of a rectangle again, by the average along the side. All four are taken to be turned by the same angle. */
  function sides(C: Point[]): Point[] | null {
    const mx = (C[0]!.x + C[2]!.x) / 2, my = (C[0]!.y + C[2]!.y) / 2, h = 0.5, from = -4 * Q, N = Math.round(8.5 * Q / h) + 1, PAD = 30, TURN = 10, clip = Math.max(8 * noise, 3);
    const all = C.map((a, i) => {
      const b = C[(i + 1) % 4]!, l = dist(a, b), ux = (b.x - a.x) / l, uy = (b.y - a.y) / l, out = (a.x - mx) * uy - (a.y - my) * ux < 0 ? -1 : 1, nx = uy * out, ny = -ux * out, rows = Math.max(12, Math.min(80, Math.round(l * 0.37))), v: Float32Array[] = [], u: number[] = [];
      for (let r = 0; r < rows; r++) { const t = l * (0.13 + 0.74 * (r + 0.5) / rows), o = new Float32Array(N + 2 * PAD); for (let j = 0; j < o.length; j++) { const d = from + (j - PAD) * h; o[j] = see(a.x + ux * t + nx * d, a.y + uy * t + ny * d); } v.push(o); u.push(t - l / 2); }
      const turned = Array.from({ length: 2 * TURN + 1 }, (_, e) => {
        const tan = Math.tan((e - TURN) * 0.3 * Math.PI / 180) * out, S = new Float64Array(N), up = new Float64Array(N), level = new Float64Array(N), peaks: number[] = [];
        for (let r = 0; r < rows; r++) { const shift = Math.max(3 - PAD, Math.min(PAD - 3, Math.round(tan * u[r]! / h))) + PAD, o = v[r]!; for (let j = 0; j < N; j++) { const d = o[j + shift + 2]! - o[j + shift - 2]!; S[j]! += Math.max(-clip, Math.min(clip, d)) / rows; level[j]! += o[j + shift]! / rows; if (d > 0) up[j]! += 1 / rows; } }
        for (let j = 1; j < N - 1; j++) { const z = Math.abs(S[j]!); if (z >= Math.abs(S[j - 1]!) && z > Math.abs(S[j + 1]!) && z > Math.max(1.2 * noise, 0.15) && Math.max(up[j]!, 1 - up[j]!) > 0.75 && z > 1.6 * Math.min(Math.abs(S[Math.max(0, j - 8)]!), Math.abs(S[Math.min(N - 1, j + 8)]!))) peaks.push(j); }
        return { S, level, peaks, tan, most: Math.max(0, ...peaks.map(j => Math.abs(S[j]!))) };
      });
      return { a, b, l, nx, ny, turned };
    });
    let turn = 0, best = -1; for (let e = 0; e <= 2 * TURN; e++) { let s = 0; for (const f of all) s += f.turned[e]!.most / (Math.max(...f.turned.map(p => p.most)) || 1); if (s > best + 1e-9) { best = s; turn = e; } }
    const lines: Line[] = [];
    for (const f of all) {
      const g = f.turned.slice(Math.max(0, turn - 2), turn + 3).reduce((a, b) => b.most > a.most ? b : a), { S, level, peaks } = g, j = peaks.filter(j => Math.abs(S[j]!) > 0.25 * g.most).pop(); if (j === undefined) return null;
      let t = from + j * h;
      // Brighter outwards: the outer end of a shadow, or a dark rim. If it gets darker further in, and stays dark in between, that is where the thing ends.
      if (S[j]! > 0) { const dark = level[Math.max(0, j - 4)]!, paper = level[Math.min(N - 1, j + 5)]!, i = peaks.filter(i => i < j && -S[i]! > 0.45 * S[j]!).reverse().find(i => { let most = -Infinity; for (let w = i + 4; w <= j - 4; w++) most = Math.max(most, level[w]!); return most <= paper - 0.4 * (paper - dark); }); if (i !== undefined) t = from + ((j - i) * h < 1.3 * Q ? (i + j) / 2 : i) * h; /* a thin line can be either: take its middle */ }
      const d = g.tan * f.l / 2; lines.push([f.a.x + f.nx * (t - d), f.a.y + f.ny * (t - d), f.b.x + f.nx * (t + d), f.b.y + f.ny * (t + d)]);
    }
    const R = lines.map((q, i) => { const p = lines[(i + 3) % 4]!, a = p[2] - p[0], b = p[3] - p[1], c = q[2] - q[0], d = q[3] - q[1], t = ((q[0] - p[0]) * d - (q[1] - p[1]) * c) / (a * d - b * c); return { x: p[0] + a * t, y: p[1] + b * t }; });
    return R.every(p => Number.isFinite(p.x + p.y)) ? R : null;
  }
  let steep: Float32Array | undefined; // how steep it is at each pixel, for a first look
  /** A round thing together with its shadow: the circle along which there is an edge almost everywhere. */
  function ring(cx: number, cy: number, l: number, b: number): { x: number; y: number; r: number; s: number } {
    const cap = Math.max(6 * noise, 1.5), share = (x: number, y: number, r: number, n: number) => { let t = 0; for (let i = 0; i < n; i++) { const z = 2 * Math.PI * i / n, c = Math.cos(z), s = Math.sin(z), px = x + c * r, py = y + s * r; t += Math.min(cap, Math.abs(see(px + c, py + s) - see(px - c, py - s))); } return t / n / cap; };
    if (!steep) { steep = new Float32Array(n); for (let y = 1; y < H - 1; y++) for (let x = 1, i = y * W + 1; x < W - 1; x++, i++) { const u = A[i + 1]! - A[i - 1]!, v = A[i + W]! - A[i - W]!; steep[i] = Math.min(cap, Math.sqrt(u * u + v * v)); } }
    const dir = Array.from({ length: 24 }, (_, i) => [Math.cos(i * Math.PI / 12), Math.sin(i * Math.PI / 12)] as const), rough = (x: number, y: number, r: number) => { let t = 0; for (const [c, s] of dir) { const px = Math.round(x + c * r), py = Math.round(y + s * r); if (px > 0 && py > 0 && px < W && py < H) t += steep![py * W + px]!; } return t / 24 / cap; };
    const some: { x: number; y: number; r: number; s: number }[] = [], D = (l - b * 0.6) / 2; const step = Math.max(Q, l / 50); for (let y = -D; y <= D; y += step) for (let x = -D; x <= D; x += step) for (let r = 0.3 * b; r <= 0.55 * l; r += 0.6 * step) some.push({ x: cx + x, y: cy + y, r, s: rough(cx + x, cy + y, r) });
    let best = { x: 0, y: 0, r: 0, s: 0 };
    for (const o of some.sort((a, b) => b.s - a.s).slice(0, 16)) { o.s = share(o.x, o.y, o.r, 90); for (let d = step * 0.6; d > 0.15; d /= 1.7) for (let z = 0, moved = true; moved && z < 12; z++) { moved = false; for (let i = 0; i < 27; i++) { const x = o.x + (i % 3 - 1) * d, y = o.y + ((i / 3 | 0) % 3 - 1) * d, r = o.r + ((i / 9 | 0) - 1) * d, s = share(x, y, r, 90); if (s > o.s) { Object.assign(o, { x, y, r, s }); moved = true; } } } if (o.s > best.s) best = o; }
    return best;
  }
  function circle(p: Point[]): { x: number; y: number; r: number; off: number } | null {
    let on = p, c = { x: 0, y: 0, r: 0, off: 9 };
    for (let z = 0; z < 6; z++) {
      const n = on.length; if (n < 20) return null; let mx = 0, my = 0, uu = 0, uv = 0, vv = 0, a = 0, b = 0, s = 0; for (const t of on) { mx += t.x / n; my += t.y / n; }
      for (const t of on) { const u = t.x - mx, v = t.y - my, w = u * u + v * v; uu += u * u; uv += u * v; vv += v * v; a += u * w / 2; b += v * w / 2; s += w; }
      const d = uu * vv - uv * uv, x = (a * vv - b * uv) / d, y = (b * uu - a * uv) / d, r = Math.sqrt(x * x + y * y + s / n), far = p.map(t => Math.abs(Math.hypot(t.x - x - mx, t.y - y - my) - r)), off = median(far); c = { x: x + mx, y: y + my, r, off }; on = p.filter((_, i) => far[i]! <= Math.max(0.6, 2.5 * off));
    }
    return c.off < 0.35 * Q && on.length > 0.6 * p.length ? c : null;
  }

  function look(p: Point[]): void {
    const about = measureContour(p), B = about.bounds; if (about.area < 250 * Q * Q || B.x <= rim + 2 || B.y <= rim + 2 || B.x + B.width >= W - rim - 2 || B.y + B.height >= H - rim - 2) return;
    const box = minAreaRect(p), near = (a: number, b: number) => Math.abs(a - b) < 0.35 * Q; if (tried.some(t => near(t.x, about.centroid.x) && near(t.y, about.centroid.y) && near(t.l, box.length) && near(t.b, box.breadth) && Math.abs(t.area / about.area - 1) < 0.01)) return;
    // Mostly covered by parts already measured?
    { let all = 0, on = 0; const ys = new Map<number, [number, number]>(); for (const q of p) { const y = Math.round(q.y), e = ys.get(y); if (e) { e[0] = Math.min(e[0], q.x); e[1] = Math.max(e[1], q.x); } else ys.set(y, [q.x, q.x]); } for (const [y, [x0, x1]] of ys) if (y >= 0 && y < H && y % 2 === 0) for (let x = Math.max(0, Math.round(x0)); x <= x1 && x < W; x += 2) { all++; if (part[y * W + x]) on++; } if (on > 0.5 * all) return; }
    tried.push({ ...about.centroid, l: box.length, b: box.breadth, area: about.area });
    // Look across the outline at every point, and move it to the edge.
    const N = Math.round(about.perimeter / (Q * 0.5)), at = (i: number) => p[Math.floor((i + N) % N * p.length / N)]!, s = Array.from({ length: N }, (_, i) => { let x = 0, y = 0; for (let j = -3; j <= 3; j++) { x += at(i + j).x / 7; y += at(i + j).y / 7; } return { x, y }; });
    let turn = 0; for (let i = 0; i < N; i++) { const a = s[i]!, b = s[(i + 1) % N]!; turn += a.x * b.y - b.x * a.y; }
    const out: Point[] = [], off = s.map((c, i) => {
      const a = s[(i + N - 4) % N]!, b = s[(i + 4) % N]!, l = (dist(a, b) || 1) * Math.sign(turn), nx = (b.y - a.y) / l, ny = -(b.x - a.x) / l, V = (t: number) => see(c.x + nx * t, c.y + ny * t); out.push({ x: nx, y: ny });
      const from = -5 * Q, v = new Float64Array(16 * Q + 21); for (let j = 0; j < v.length; j++) v[j] = V(from + (j - 10) * 0.5);
      const S = Array.from({ length: 16 * Q + 1 }, (_, j) => v[j + 12]! - v[j + 8]!), D = (j: number) => Math.abs(v[j + 12]! - v[j + 8]!), most = Math.max(...S.map(Math.abs)), edge = (j: number, f: number) => D(j) >= D(j - 1) && D(j) >= D(j + 1) && D(j) > f * Math.min(D(j + 8), D(j - 8));
      for (let j = S.length - 2; j > 0; j--) if (D(j) > Math.max(2.5 * noise, 0.3, 0.5 * most) && D(j) > D(j + 1) && edge(j, 1.6)) {
        const t = from + j * 0.5;
        if (S[j]! > 0) for (let i = j - Math.round(1.2 * Q); i > 0 && i > j - 9 * Q; i--) if (S[i]! < 0 && D(i) > 0.45 * D(j) && edge(i, 1.3)) { const u = from + i * 0.5, paper = V(t + 2.5), dark = V(t - 2); let top = -Infinity; for (let w = u + 2; w <= t - 2; w += 0.5) top = Math.max(top, V(w)); if (top <= paper - 0.4 * (paper - dark)) return t - u < 1.3 * Q ? (t + u) / 2 : u; }
        return t;
      }
      return NaN;
    });
    const hit = off.filter(v => !Number.isNaN(v)).length; if (hit < 0.6 * N) return;
    const flat = off.map((_, i) => { const a: number[] = []; for (let j = -10; j <= 10; j++) { const v = off[(i + j + N) % N]!; if (!Number.isNaN(v)) a.push(v); } return a.length > 2 ? median(a) : 0; }), rough = off.filter((v, i) => Math.abs(v - flat[i]!) > 0.5 * Q).length / hit;
    const line = s.map((c, i) => ({ x: c.x + out[i]!.x * flat[i]!, y: c.y + out[i]!.y * flat[i]! })), rect = minAreaRect(line), full = measureContour(line).area / (rect.length * rect.breadth), score = hit / N - 0.5 * rough;
    const add = (points: Point[], corners: Point[], length: number, breadth: number, area: number, s: number) => { const x = corners.reduce((t, p) => t + p.x / 4, 0), y = corners.reduce((t, p) => t + p.y / 4, 0); found.push({ points, corners, length, breadth, area, center: { x, y }, score: s + Math.min(0.1, area / Q / Q / 50000), inside: false }); };
    const round = (x: number, y: number, r: number, s: number) => add(Array.from({ length: 120 }, (_, i) => ({ x: x + r * Math.cos(i * Math.PI / 60), y: y + r * Math.sin(i * Math.PI / 60) })), [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => ({ x: x + a! * r, y: y + b! * r })), 2 * r, 2 * r, Math.PI * r * r, s);
    const o = rect.length / rect.breadth < 1.08 && full < 0.86 ? circle(line.filter((_, i) => !Number.isNaN(off[i]!))) : null; if (o) return round(o.x, o.y, o.r, score - 0.1);
    const C = full > 0.8 ? sides(rect.corners) : null, R = C && sides(C);
    if (R) {
      const [a, b, c, d] = R as [Point, Point, Point, Point], u = (dist(a, b) + dist(c, d)) / 2, v = (dist(b, c) + dist(d, a)) / 2;
      if (Math.max(Math.abs(dist(a, b) - dist(c, d)) / u, Math.abs(dist(b, c) - dist(d, a)) / v, Math.abs(dist(a, c) / dist(b, d) - 1)) < 0.03) {
        // Draw it with round corners, as far as the outline stays away from the corners.
        const r = Math.min(0.5 * Math.min(u, v), median(R.map(c => Math.min(...line.map(p => dist(c, p))))) / (Math.SQRT2 - 1)), P: Point[] = [];
        R.forEach((c, i) => { const p = R[(i + 3) % 4]!, q = R[(i + 1) % 4]!, l = dist(c, p), k = dist(c, q), e = { x: (p.x - c.x) / l, y: (p.y - c.y) / l }, f = { x: (q.x - c.x) / k, y: (q.y - c.y) / k }; for (let z = 0; z <= 8; z++) { const g = z * Math.PI / 16, x = r * (1 - Math.sin(g)), y = r * (1 - Math.cos(g)); P.push({ x: c.x + e.x * x + f.x * y, y: c.y + e.y * x + f.y * y }); } });
        return add(P, R, Math.max(u, v), Math.min(u, v), measureContour(P).area, score);
      }
    }
    if (full > 0.68 && rect.length / rect.breadth < 1.5) { const g = ring(rect.center.x, rect.center.y, rect.length, rect.breadth); if (g.s > 0.8) round(g.x, g.y, g.r, Math.min(score, g.s) - 0.1); }
  }

  for (const reach of [0.5, 1, 1.75, 2.5, 3.5]) {
    const size = 2 * Math.round(reach * Q) + 1, thick = cv.morphology(image(m), { operation: "dilate", size }).data, open = mask(thick, 0, 255), { components, labels } = cv.components(open), paper = labels[W + 1]!;
    // What the thickened edges close off from the rest of the paper.
    const shut = cv.morphology(cv.morphology(mask(labels, paper, 0), { operation: "erode", size }), { operation: "open", size: 5 * Q + 1 });
    for (const q of cv.findContours(shut, { simplify: false })) look(q.points);
    // Each closed-off area by itself: a lid without the shadow around it.
    if (reach < 2) for (const c of components) if (c.label !== paper && c.area > 150 * Q * Q) { const q = cv.findContours(cv.morphology(mask(labels, c.label, 255), { operation: "dilate", size }), { simplify: false }); if (q.length) look(q.reduce((a, b) => b.points.length > a.points.length ? b : a).points); }
    // Edges with gaps: take together what is close, and go round it.
    const near = cv.components(cv.morphology(image(m), { operation: "dilate", size: 2 * Math.round(3 * reach * Q) + 1 })).labels, groups = new Map<number, Point[]>();
    for (let i = 0; i < n; i++) if (m[i] && !(m[i - 1] && m[i + 1])) { const l = near[i]!, g = groups.get(l); if (g) g.push({ x: i % W, y: i / W | 0 }); else groups.set(l, [{ x: i % W, y: i / W | 0 }]); }
    for (const g of groups.values()) { if (g.length < 30) continue; const h = hull(g); look(h.flatMap((a, i) => { const b = h[(i + 1) % h.length]!, l = Math.max(1, Math.round(dist(a, b))); return Array.from({ length: l }, (_, t) => ({ x: a.x + (b.x - a.x) * t / l, y: a.y + (b.y - a.y) * t / l })); })); }
  }
  // Of overlapping ones keep the best, but not one that lies inside a larger one that is almost as good: that is print.
  found.sort((a, b) => b.score - a.score);
  for (const a of found) a.inside = found.some(b => b !== a && b.area > 1.15 * a.area && b.score > a.score - 0.25 && dist(a.center, b.center) + a.breadth / 2 < b.length / 2);
  const kept: Found[] = []; for (const a of found) if (!a.inside && !kept.some(b => dist(a.center, b.center) < 0.45 * (a.breadth + b.breadth))) kept.push(a);
  const f = scale / Q, back = (p: Point) => ({ x: (p.x + 0.5) * f - 0.5, y: (p.y + 0.5) * f - 0.5 });
  return kept.map(a => ({ points: a.points.map(back), corners: a.corners.map(back), length: a.length * f, breadth: a.breadth * f, area: a.area * f * f, center: back(a.center) }));
}

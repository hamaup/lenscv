// What moves in a video: single points, one thing, everything (fixed camera), and the camera itself (shake).
import { motionBase64 } from "./motion-wasm.js";
import { fail, int, num, options, pts, show, source, type Image, type ImageLike, type Point, type Rect } from "./base.js";
import { similarity, type V2 } from "./fit.js";
import { alike, areaOf, Filter, looks, type Looks, type Plane } from "./tracker.js";
export { LensCVError } from "./base.js";
export type { ErrorCode, Image, ImageLike, Point, Rect } from "./base.js";

/** One picture of a video, made ready by `frame`: gray, with smaller and smaller copies. */
export interface Frame { width: number; height: number; /** @internal */ data: Uint8Array<ArrayBuffer>; /** @internal */ sizes: number[]; /** @internal */ starts: number[]; /** @internal */ levels?: number }
export interface TrackedPoint extends Point {
  /** false: the point left the picture, or nothing there can be followed. */
  ok: boolean;
  /** Mean brightness difference (0 to 255) between the old and the new surroundings. High = probably wrong or covered. */
  difference: number;
}
/** How the whole picture moved between two frames. */
export interface CameraMotion {
  /** Movement of the middle of the picture, in pixels. */
  dx: number; dy: number;
  /** Turn in degrees, positive = clockwise on screen, and size (1 = same). */
  angle: number; scale: number;
  /** Share of the points that agree, 0 to 1. */
  confidence: number;
  width: number; height: number;
}
const LV = 4, { min, max, hypot, floor } = Math;
interface X { memory: WebAssembly.Memory; __heap_base: WebAssembly.Global; gray(...a: number[]): void; half(...a: number[]): void; corner(...a: number[]): void; track(...a: number[]): void; moved(...a: number[]): void; clean(...a: number[]): number }
const isFrame = (f: Frame | ImageLike): f is Frame => !!f && (f as Frame).data instanceof Uint8Array && Array.isArray((f as Frame).starts);

export class Motion {
  /** @internal */ readonly x: X;
  /** @internal use `loadMotion()` */
  constructor(x: WebAssembly.Exports) { this.x = x as never; }
  /** @internal Work areas, reused by every call. */
  room(sizes: number[]): { at: number[]; heap: Uint8Array<ArrayBuffer> } {
    let e = Math.ceil(Number(this.x.__heap_base.value) / 16) * 16; const at = sizes.map(n => { const p = e; e += n + 47 & ~15; return p; }), m = this.x.memory, more = e - m.buffer.byteLength;
    if (more > 0) try { m.grow(Math.ceil(more / 65536)); } catch { fail("OUT_OF_MEMORY", `This frame needs about ${Math.ceil(e / 1048576)} MB of working memory, which is not available. Use smaller frames.`); }
    return { at, heap: new Uint8Array(m.buffer as ArrayBuffer) };
  }

  /** Make a picture ready. All functions also take plain images, but when a picture is used twice (now as the new one, next as the old one) preparing it once saves time. */
  frame(image: ImageLike | Frame): Frame {
    if (isFrame(image)) return image;
    const s = source("frame", image), sizes: number[] = [], starts: number[] = []; let w = s.w, h = s.h, n = 0;
    for (let l = 0; l < LV; l++) { sizes.push(w, h); starts.push(n); n += w * h; w = w + 1 >> 1; h = h + 1 >> 1; }
    const { at: [i, o, t], heap } = this.room([s.d.length, n, 2 * s.w + 64]) as { at: [number, number, number]; heap: Uint8Array<ArrayBuffer> };
    if (s.c === 4) { heap.set(s.d, i); this.x.gray(i, o, s.w * s.h); } else heap.set(s.d, o);
    for (let l = 1; l < LV; l++) this.x.half(o + starts[l - 1]!, sizes[2 * l - 2]!, sizes[2 * l - 1]!, o + starts[l]!, t);
    return { width: s.w, height: s.h, data: heap.slice(o, o + n), sizes, starts };
  }

  /** Points that are easy to follow (corners and spots), strongest first. */
  goodPoints(image: ImageLike | Frame, o: { max?: number; minDistance?: number; quality?: number; inside?: Rect } = {}): Point[] {
    const fn = "goodPoints", f = this.frame(image); options(fn, o, ["max", "minDistance", "quality", "inside"]);
    const most = int(fn, "max", o.max ?? 300, 1, 100000), q = num(fn, "quality", o.quality ?? 0.01, 0, 1), { width: w, height: h } = f, dist = num(fn, "minDistance", o.minDistance ?? max(4, Math.sqrt(w * h / most) * 0.5), 0), b = o.inside ? box(fn, "inside", o.inside) : { x: 0, y: 0, width: w, height: h };
    if (w < 8 || h < 8) return [];
    const { at: [i, e, t], heap } = this.room([w * h, 4 * w * h, 36 * w]) as { at: [number, number, number]; heap: Uint8Array<ArrayBuffer> }; heap.set(f.data.subarray(0, w * h), i); this.x.corner(i, w, h, e, t);
    const E = new Float32Array(heap.buffer, e, w * h), x0 = max(2, Math.ceil(b.x)), y0 = max(2, Math.ceil(b.y)), x1 = min(w - 3, floor(b.x + b.width - 1)), y1 = min(h - 3, floor(b.y + b.height - 1)); let top = 0;
    for (let y = y0; y <= y1; y++) for (let x = x0, p = y * w + x; x <= x1; x++, p++) if (E[p]! > top) top = E[p]!;
    const c: number[] = [], least = max(top * q, 100);
    for (let y = y0; y <= y1; y++) for (let x = x0, p = y * w + x; x <= x1; x++, p++) { const v = E[p]!; if (v >= least && v >= E[p - 1]! && v > E[p + 1]! && v >= E[p - w]! && v > E[p + w]! && v >= E[p - w - 1]! && v > E[p + w + 1]! && v >= E[p - w + 1]! && v > E[p + w - 1]!) c.push(p); }
    c.sort((a, b) => E[b]! - E[a]!);
    const out: Point[] = [], g = max(1, dist), grid = new Map<number, Point[]>();
    for (const p of c) { const x = p % w, y = (p - x) / w, X = floor(x / g), Y = floor(y / g); let near = false; for (let j = -1; j <= 1 && !near; j++) for (let i = -1; i <= 1; i++) if (grid.get((Y + j) * 65536 + X + i)?.some(q => hypot(q.x - x, q.y - y) < dist)) { near = true; break; } if (near) continue; const k = Y * 65536 + X, v = { x, y }; (grid.get(k) ?? grid.set(k, []).get(k)!).push(v); out.push(v); if (out.length >= most) break; }
    return out;
  }

  /** Where points of the picture `from` are in the picture `to` (a moment later). `window`: size of the surroundings that are compared (odd, 5 to 33, default 21). */
  trackPoints(from: ImageLike | Frame, to: ImageLike | Frame, points: readonly Point[], o: { window?: number; guess?: readonly Point[] } = {}): TrackedPoint[] {
    const fn = "trackPoints"; options(fn, o, ["window", "guess"]); const a = this.frame(from), b = this.frame(to), win = int(fn, "window", o.window ?? 21, 5, 33, true), n = points?.length; pts(fn, points, 0); if (o.guess) pts(fn, o.guess, n, true);
    if (a.width !== b.width || a.height !== b.height) fail("BAD_IMAGE", `${fn}: both pictures must have the same size, got ${a.width} x ${a.height} and ${b.width} x ${b.height}.`);
    if (!n) return [];
    const { at, heap } = this.room([a.data.length, b.data.length, 4 * LV, 8 * LV, 8 * n, 8 * n, 8 * n]), [A, B, O, W, P, Q, R] = at as [number, number, number, number, number, number, number];
    heap.set(a.data, A); heap.set(b.data, B); new Int32Array(heap.buffer, O, LV).set(a.starts); new Int32Array(heap.buffer, W, 2 * LV).set(a.sizes);
    const p = new Float32Array(heap.buffer, P, 2 * n), q = new Float32Array(heap.buffer, Q, 2 * n), r = new Float32Array(heap.buffer, R, 2 * n), g = o.guess ?? points; for (let i = 0; i < n; i++) { p[2 * i] = points[i]!.x; p[2 * i + 1] = points[i]!.y; q[2 * i] = g[i]!.x; q[2 * i + 1] = g[i]!.y; }
    this.x.track(A, B, O, W, a.levels ?? LV, P, Q, R, n, win, 30);
    return Array.from({ length: n }, (_, i) => ({ x: q[2 * i]!, y: q[2 * i + 1]!, ok: !!r[2 * i], difference: r[2 * i + 1]! }));
  }

  /** How the camera moved between two pictures. Things that move by themselves are ignored as long as most of the picture stands still. null when it cannot tell. */
  motionBetween(from: ImageLike | Frame, to: ImageLike | Frame): CameraMotion | null {
    // large pictures: half the size is exact enough and much faster
    const F = this.frame(from), G = this.frame(to), k = max(F.width, F.height) > 1000 ? 2 : 1, half = (f: Frame): Frame => { const c = f.starts[1]!, w = f.sizes[2]!, h = f.sizes[3]!, z = f.sizes.slice(2); z.push(z.at(-2)!, z.at(-1)!); const st = f.starts.slice(1).map(v => v - c); st.push(st.at(-1)!); return { width: w, height: h, data: f.data.subarray(c), sizes: z, starts: st, levels: LV - 1 }; }, a = k > 1 ? half(F) : F, b = k > 1 ? half(G) : G;
    const p = this.goodPoints(a, { max: 300 }), q = this.trackPoints(a, b, p, { window: 15 }), cx = (a.width - 1) / 2, cy = (a.height - 1) / 2, A: V2[] = [], B: V2[] = [];
    q.forEach((t, i) => { if (t.ok && t.difference < 40) { A.push([p[i]!.x - cx, p[i]!.y - cy]); B.push([t.x - cx, t.y - cy]); } });
    const f = similarity(A, B, 0.8); if (!f || f.used.length < 8 || f.used.length < 0.3 * A.length) return null;
    const [c, s, dx, dy] = f.m; return { dx: k * dx, dy: k * dy, angle: Math.atan2(s, c) * 180 / Math.PI, scale: hypot(c, s), confidence: f.used.length / A.length, width: F.width, height: F.height };
  }

  /** Follow one thing. `box`: where it is in this first picture. Then call `update` with every next picture. */
  follow(image: ImageLike | Frame, start: Rect): Tracker { return new Tracker(this, this.frame(image), box("follow", "box", start)); }
  /** Find what moves in front of a camera that stands still. Call `update` with every picture. */
  watch(o: { sensitivity?: number; memory?: number } = {}): MotionDetector { return new MotionDetector(this, o); }
}
function box(fn: string, name: string, b: Rect): Rect { if (!b || typeof b !== "object") fail("BAD_OPTION", `${fn}: ${name} must be {x, y, width, height}, got ${show(b)}.`); for (const k of ["x", "y"] as const) num(fn, `${name}.${k}`, b[k]); for (const k of ["width", "height"] as const) num(fn, `${name}.${k}`, b[k], 1); return { x: b.x, y: b.y, width: b.width, height: b.height }; }

export interface Tracked {
  /** Where the thing is. While `found` is false: where it was last seen. */
  box: Rect;
  found: boolean;
  /** How much it looks like before, up to 1. */
  score: number;
}
/** Follows one thing. Made by `motion.follow(image, box)`. */
export class Tracker {
  readonly #m: Motion; #box: Rect; #filter: Filter; #lost = 0; #n = 1; #vx = 0; #vy = 0; #usual = 0.6; #like = 0.9; #first: Looks; #now: Looks; readonly #w: number; readonly #h: number;
  /** @internal */
  constructor(m: Motion, f: Frame, b: Rect) {
    if (b.x < 0 || b.y < 0 || b.x + b.width > f.width || b.y + b.height > f.height || b.width < 8 || b.height < 8) fail("BAD_OPTION", `follow: the box must lie inside the ${f.width} x ${f.height} picture and be at least 8 x 8, got ${b.x}, ${b.y}, ${b.width} x ${b.height}.`);
    this.#m = m; this.#box = b; this.#w = f.width; this.#h = f.height; const [w, h] = areaOf(b); this.#filter = new Filter(this.#plane(f, w), mid(b)[0], mid(b)[1], w, h, b.width, b.height); this.#first = this.#now = looks(this.#plane(f, w), b);
  }
  #plane(f: Frame, w: number): Plane { let l = 0; while (l < LV - 1 && w / (2 << l) >= 110) l++; const W = f.sizes[2 * l]!, H = f.sizes[2 * l + 1]!; return { d: f.data.subarray(f.starts[l]!, f.starts[l]! + W * H), w: W, h: H, k: 1 / (1 << l) }; }
  update(image: ImageLike | Frame): Tracked {
    const f = this.#m.frame(image), b = this.#box; if (f.width !== this.#w || f.height !== this.#h) fail("BAD_IMAGE", `update: all pictures must have the same size, got ${f.width} x ${f.height} after ${this.#w} x ${this.#h}.`);
    let best = { x: 0, y: 0, s: 1, peak: -1, raw: 0 };
    const look = (cx: number, cy: number, s: number, worth: number, old = false) => { const [w, h] = areaOf(b).map(v => v * s) as [number, number], r = this.#filter.find(this.#plane(f, w), cx, cy, w, h, old); if (r.peak * worth > best.peak) best = { x: cx + r.dx, y: cy + r.dy, s, peak: r.peak * worth, raw: r.peak }; };
    const [cx, cy] = mid(b); if (this.#lost > 3) this.#vx = this.#vy = 0;
    if (!this.#lost) {
      look(cx + this.#vx, cy + this.#vy, 1, 1); if (hypot(best.x - cx - this.#vx, best.y - cy - this.#vy) > 0.25 * min(b.width, b.height)) { const { x, y } = best; look(x, y, 1, 1); }
      const { x, y } = best; look(x, y, 1.04, 0.985); look(x, y, 0.96, 0.985);
    } else {
      // Lost: look in more and more places around, for what it looked like at the start and when last seen.
      const [w, h] = areaOf(b), r = min(4, 1 + floor(this.#lost / 4)), k = [1, 1.15, 0.87][this.#lost % 3]!; for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { const X = cx + i * w * 0.4, Y = cy + j * h * 0.4; if (X > 0 && Y > 0 && X < f.width && Y < f.height) look(X, Y, k, 1, this.#lost % 2 === 0); }
      const { x, y, s, raw } = best; if (raw > 0.5 * this.#usual) { best.peak = -1; look(x, y, s, 1); if (best.raw < raw) { best.peak = -1; look(x, y, s, 1, true); } }
    }
    const like1 = (l: Looks) => max(alike(this.#first, l), alike(this.#now, l)), judge = () => {
      const p = best.raw, bw = min(f.width * 1.5, max(6, b.width * best.s)), bh = b.height * bw / b.width, pl = this.#plane(f, areaOf({ ...b, width: bw, height: bh })[0]); let at: Rect = { x: best.x + 0.5 - bw / 2, y: best.y + 0.5 - bh / 2, width: bw, height: bh }, seen = looks(pl, at), like = like1(seen);
      // Small steps to where the pattern fits best: fine patterns look different when one pixel off.
      if (p > 0.12 && like > 0.1) for (let st = min(bw, bh) / 14, n = 0; st * pl.k > 0.4 && n < 12; n++) { let moved = false; for (const [u, v, g] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const) { const e = g * st, k = 1 + e / bw, t = { x: at.x + u * st - e / 2, y: at.y + v * st - at.height * (k - 1) / 2, width: at.width * k, height: at.height * k }; if (g && Math.abs(t.width / b.width - 1) > 0.06) continue; const z = looks(pl, t), l = like1(z); if (l > like + 0.002) { at = t; seen = z; like = l; moved = true; } } if (!moved) st /= 2; }
      return { p, at, seen, like, how: min(1.2, p / this.#usual) * like / this.#like, x: at.x + at.width / 2 - 0.5, y: at.y + at.height / 2 - 0.5, s: best.s };
    };
    let r = judge();
    if (r.how < 0.75) {
      // The outline alone is not sure. Look for the thing's own pattern and brightness nearby, then ask the outline again.
      const pl = this.#plane(f, areaOf(b)[0]), R = this.#lost ? min(12, 5 + this.#lost) : 5, sx = b.width / 7, sy = b.height / 7, px = b.x + this.#vx, py = b.y + this.#vy, found: { x: number; y: number; l: number }[] = [];
      for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) { const x = px + i * sx, y = py + j * sy; if (x < -b.width / 2 || y < -b.height / 2 || x > f.width - b.width / 2 || y > f.height - b.height / 2) continue; found.push({ x, y, l: like1(looks(pl, { ...b, x, y })) }); }
      found.sort((a, c) => c.l - a.l); const tried: typeof found = [];
      for (const c of found) { if (tried.length >= 3 || c.l < 0.4) break; if (tried.some(t => Math.abs(t.x - c.x) < 2 * sx && Math.abs(t.y - c.y) < 2 * sy)) continue; tried.push(c); best = { x: 0, y: 0, s: 1, peak: -1, raw: 0 }; const X = c.x + b.width / 2 - 0.5, Y = c.y + b.height / 2 - 0.5; look(X, Y, 1, 1); if (hypot(best.x - X, best.y - Y) > 0.35 * min(b.width, b.height)) continue; const z = judge(); if (z.how > r.how) r = z; }
    }
    const { p, at, seen, like } = r; best = { x: r.x, y: r.y, s: r.s, peak: p, raw: p };
    const how = r.how, ok = p > max(0.12, 0.3 * this.#usual) && (this.#lost ? p > 0.5 * this.#usual && like > 0.8 * this.#like : how > 0.45 && like > 0.35 * this.#like) && best.x > 0 && best.y > 0 && best.x < f.width && best.y < f.height, score = min(1, like * min(1, 0.4 + p / this.#usual));
    if (!ok) { this.#lost++; return { box: { ...b }, found: false, score }; }
    if (!this.#lost) { this.#vx = 0.5 * this.#vx + 0.5 * (best.x - cx - this.#vx); this.#vy = 0.5 * this.#vy + 0.5 * (best.y - cy - this.#vy); this.#usual += (p - this.#usual) * 0.05; this.#like += (like - this.#like) * 0.05; }
    this.#lost = 0; this.#box = at;
    if (p > 0.6 * this.#usual && like > 0.75 * this.#like) { this.#now = { v: this.#now.v.map((v, i) => 0.92 * v + 0.08 * seen.v[i]!), mean: 0.92 * this.#now.mean + 0.08 * seen.mean, sd: 0.92 * this.#now.sd + 0.08 * seen.sd }; const [aw, ah] = areaOf(this.#box); this.#filter.learn(this.#plane(f, aw), best.x, best.y, aw, ah, max(0.02, 1 / ++this.#n)); }
    return { box: { ...this.#box }, found: true, score };
  }
}
const mid = (b: Rect): [number, number] => [b.x + b.width / 2 - 0.5, b.y + b.height / 2 - 0.5];

export interface Moved {
  /** 255 where something moved, 0 elsewhere. Pass it to `components` to get boxes. */
  mask: Image;
  /** Share of the picture that moved, 0 to 1. */
  share: number;
  /** false while it is still learning what the empty scene looks like (the first pictures), and when nearly everything changed (the camera moved, a light went on). */
  ready: boolean;
}
/** Finds what moves in front of a fixed camera. Made by `motion.watch()`. */
export class MotionDetector {
  readonly #m: Motion; readonly #k: number; readonly #rate: number; readonly #stay: number; #w = 0; #h = 0; #me = new Uint16Array(0); #va = new Uint16Array(0); #ca = new Uint16Array(0); #cc = new Uint16Array(0); #n = 0; #big = 0;
  /** @internal */
  constructor(m: Motion, o: { sensitivity?: number; memory?: number }) { const fn = "watch"; options(fn, o, ["sensitivity", "memory"]); this.#m = m; this.#k = 4.5 - 3 * num(fn, "sensitivity", o.sensitivity ?? 0.5, 0, 1); this.#rate = num(fn, "memory", o.memory ?? 200, 2, 100000); this.#stay = min(60000, this.#rate / 5); }
  update(image: ImageLike | Frame): Moved {
    const f = this.#m.frame(image), { width: w, height: h } = f, n = w * h, g = f.data.subarray(0, n), first = w !== this.#w || h !== this.#h;
    if (first) { this.#w = w; this.#h = h; this.#n = 0; this.#me = Uint16Array.from(g, v => v * 16); this.#va = new Uint16Array(n).fill(16 * 40); this.#ca = new Uint16Array(n); this.#cc = new Uint16Array(n); }
    const mask = (d: Uint8ClampedArray<ArrayBuffer>): Image => ({ width: w, height: h, channels: 1, data: d }); this.#n++;
    if (first) return { mask: mask(new Uint8ClampedArray(n)), share: 0, ready: false };
    // The whole picture a bit brighter or darker (clouds, automatic exposure) is not motion.
    const R: number[] = [], st = max(1, floor(n / 4000)) | 1; for (let i = 0; i < n; i += st) { const m = this.#me[i]! / 16; if (m > 20 && g[i]! < 250) R.push(g[i]! / m); } R.sort((a, b) => a - b); const gain = R.length > 50 ? min(1.6, max(0.6, R[R.length >> 1]!)) : 1;
    const { at, heap } = this.#m.room([n, 2 * n, 2 * n, n, n, w, 2 * n, 2 * n]), [S, M, V, O, C, t, A, B] = at as [number, number, number, number, number, number, number, number]; heap.set(g, S); new Uint16Array(heap.buffer, M, n).set(this.#me); new Uint16Array(heap.buffer, V, n).set(this.#va); new Uint16Array(heap.buffer, A, n).set(this.#ca); new Uint16Array(heap.buffer, B, n).set(this.#cc);
    const rate = 256 * max(1 / this.#rate, 1 / (this.#n + 1)); this.#m.x.moved(S, n, M, V, O, rate, this.#n < 15 ? rate : rate / 8, this.#k * this.#k, gain, A, B, max(3, Math.round(this.#stay))); const on = this.#m.x.clean(O, w, h, C, t) / n;
    this.#me = new Uint16Array(heap.buffer.slice(M, M + 2 * n)); this.#va = new Uint16Array(heap.buffer.slice(V, V + 2 * n)); this.#ca = new Uint16Array(heap.buffer.slice(A, A + 2 * n)); this.#cc = new Uint16Array(heap.buffer.slice(B, B + 2 * n));
    if (on > 0.7) { if (++this.#big > 5) { this.#w = 0; this.#big = 0; } } else this.#big = 0; // a new scene: start again
    return { mask: mask(new Uint8ClampedArray(heap.buffer.slice(C, C + n))), share: on, ready: this.#n >= 10 && on <= 0.7 };
  }
}

/**
 * Take the shake out of a recorded video. `motions`: the results of `motionBetween` for picture 0 to 1, 1 to 2, ... (null counts as no motion).
 * Returns one 3x3 matrix for each picture (one more than motions): use it with `warpPerspective`. Slow, wanted movement stays.
 * `smooth`: over how many pictures (default 15 before and after). `maxZoom`: how much the picture may be enlarged so that no black edges show (default 1.15).
 */
export function steady(motions: readonly (CameraMotion | null)[], o: { smooth?: number; maxZoom?: number } = {}): { matrices: number[][]; zoom: number } {
  const fn = "steady"; options(fn, o, ["smooth", "maxZoom"]); const r = int(fn, "smooth", o.smooth ?? 15, 1, 1000), mz = num(fn, "maxZoom", o.maxZoom ?? 1.15, 1, 3);
  if (!Array.isArray(motions)) fail("BAD_OPTION", `${fn}: motions must be the list of results of motionBetween, got ${show(motions)}.`); const any = motions.find(m => m); if (!any) return { matrices: Array.from({ length: motions.length + 1 }, () => [1, 0, 0, 0, 1, 0, 0, 0, 1]), zoom: 1 };
  const W = any.width, H = any.height, path: number[][] = [[0, 0, 0, 0]]; for (const m of motions) { const p = path.at(-1)!; path.push(m ? [p[0]! + m.dx, p[1]! + m.dy, p[2]! + m.angle * Math.PI / 180, p[3]! + Math.log(m.scale)] : p.slice()); }
  const n = path.length, soft = (v: number[][], r: number) => v.map((_, t) => { const s = new Array<number>(v[0]!.length).fill(0); let z = 0; for (let d = -2 * r; d <= 2 * r; d++) { const i = t + d, k = Math.exp(-d * d / (2 * (r * 0.7) ** 2)); // beyond the ends the path goes on as it was
      const a = v[min(n - 1, max(0, i))]!, e = i < 0 ? v[0]! : i >= n ? v[n - 1]! : null, q = e ? v[min(n - 1, max(0, i < 0 ? -i : 2 * n - 2 - i))]! : null; z += k; for (let c = 0; c < s.length; c++) s[c]! += k * (e && q ? 2 * e[c]! - q[c]! : a[c]!); } return s.map(x => x / z); });
  const goal = soft(path, r), fix = path.map((p, t) => p.map((v, c) => goal[t]![c]! - v));
  const need = (c: number[]) => { let z = 1; const co = Math.cos(c[2]!), si = Math.sin(c[2]!), k = Math.exp(c[3]!); for (const [x, y] of [[-W / 2, -H / 2], [W / 2, -H / 2], [W / 2, H / 2], [-W / 2, H / 2]] as const) { // where the output corner lies in the input
      const u = x - c[0]!, v = y - c[1]!, X = (co * u + si * v) / k, Y = (-si * u + co * v) / k; z = max(z, Math.abs(X) / (W / 2), Math.abs(Y) / (H / 2)); } return z; };
  const share = fix.map(c => { if (need(c) <= mz) return 1; let a = 0, b = 1; for (let i = 0; i < 20; i++) { const m = (a + b) / 2; if (need(c.map(v => v * m)) <= mz) a = m; else b = m; } return a; }), low = share.map((_, t) => min(...share.slice(max(0, t - r), t + r + 1))), f = soft(low.map(v => [v]), max(1, r >> 1)).map((v, t) => min(v[0]!, share[t]!));
  const C = fix.map((c, t) => c.map(v => v * f[t]!)); let zoom = 1; for (let i = 0; i < 3; i++) zoom = max(zoom, ...C.map(c => need(c)));
  const cx = (W - 1) / 2, cy = (H - 1) / 2; return { zoom, matrices: C.map(c => turned(c, zoom, cx, cy)) };
}
function turned(c: readonly number[], zoom: number, cx: number, cy: number): number[] { const k = zoom * Math.exp(c[3]!), a = k * Math.cos(c[2]!), b = k * Math.sin(c[2]!); return [a, -b, cx + zoom * c[0]! - a * cx + b * cy, b, a, cy + zoom * c[1]! - b * cx - a * cy, 0, 0, 1]; }

/** The same for a live camera: only the past is known, so the picture trails slow movement a little. Call `next` with each result of `motionBetween`. */
export class LiveSteady {
  #p = [0, 0, 0, 0]; #s = [0, 0, 0, 0]; readonly #k: number; readonly #zoom: number;
  constructor(o: { smooth?: number; zoom?: number } = {}) { const fn = "LiveSteady"; options(fn, o, ["smooth", "zoom"]); this.#k = 1 / num(fn, "smooth", o.smooth ?? 15, 1, 1000); this.#zoom = num(fn, "zoom", o.zoom ?? 1.1, 1, 3); }
  /** Matrix for the newest picture. */
  next(m: CameraMotion | null): number[] {
    if (!m) return [1, 0, 0, 0, 1, 0, 0, 0, 1]; const d = [m.dx, m.dy, m.angle * Math.PI / 180, Math.log(m.scale)], room = (this.#zoom - 1) / 2; this.#p = this.#p.map((v, i) => v + d[i]!); this.#s = this.#s.map((v, i) => v + (this.#p[i]! - v) * this.#k);
    const lim = [m.width * room, m.height * room, room, room]; const c = this.#s.map((v, i) => max(-lim[i]!, min(lim[i]!, v - this.#p[i]!))); this.#s = this.#p.map((v, i) => v + c[i]!); return turned(c, this.#zoom, (m.width - 1) / 2, (m.height - 1) / 2);
  }
}

/** Load the part for videos. Call it once and keep the result. */
export async function loadMotion(): Promise<Motion> {
  return new Motion((await WebAssembly.instantiate(Uint8Array.from(atob(motionBase64), c => c.charCodeAt(0)))).instance.exports);
}

// Several photos of the same thing: where the cameras stood, where points are in space, real lengths, and how far away everything is.
import { stereoBase64 } from "./stereo-wasm.js";
import { fail, int, num, options, pts, show, source, type Image, type ImageLike, type Point } from "./base.js";
import { cross, distort, mul, planePose, reach, turn, undistortOne, unit, type V3 } from "./lens.js";
import { lensOf, type L9, type Lens } from "./lens-input.js";
import { solve, type V2 } from "./fit.js";
import { apply, centre, flip, join, minimize, placeCamera, seen, twoCameras, type RT } from "./space.js";
export { LensCVError } from "./base.js";
export type { ErrorCode, Image, ImageLike, Point } from "./base.js";
export type { Lens } from "./lens-input.js";

export interface Point3 { x: number; y: number; z: number }
/** Where a camera stands. A point p of the scene is at `rotation * p + position` seen from the camera (x right, y down, z away from it). */
export interface Place { /** 3x3 matrix, row by row. */ rotation: number[]; position: Point3 }
export interface CameraPosition extends Place {
  /** The camera itself, in the scene. */
  camera: Point3;
  /** Typical distance (RMS, in pixels) between the points used and where this place puts them. */
  error: number;
  /** For each point: does it agree? Points that do not were left out. */
  used: boolean[];
}
export type PoseWarningCode = "TOO_CLOSE" | "FEW_POINTS" | "AMBIGUOUS" | "FLAT_SCENE";
export interface RelativePose extends Place {
  used: boolean[];
  /** Typical angle in degrees between the two views of one point. Below 1 the distances are a guess, 5 to 30 is good. */
  parallax: number;
  /** Typical distance (RMS, in pixels) from where the points should be. */
  error: number;
  /** Another place that fits just as well: this happens when all points lie on one flat thing. */
  other?: Place;
  reliable: boolean;
  warnings: { code: PoseWarningCode; message: string }[];
}
const p3 = (v: ArrayLike<number>): Point3 => ({ x: v[0]!, y: v[1]!, z: v[2]! }), rad = 180 / Math.PI, sq = Math.sqrt;
const placeOf = (fn: string, p: Place): RT => { if (!p || !Array.isArray(p.rotation) || p.rotation.length !== 9 || !p.rotation.every(Number.isFinite) || !p.position) fail("BAD_OPTION", `${fn}: a place must be {rotation: 9 numbers, position: {x, y, z}}, got ${show(p)}.`); for (const k of ["x", "y", "z"] as const) num(fn, `position.${k}`, p.position[k]); return { R: p.rotation, t: [p.position.x, p.position.y, p.position.z] }; };
const outOf = (p: RT): Place => ({ rotation: p.R, position: p3(p.t) });
const dirs = (fn: string, l: L9, p: readonly Point[]): V2[] => { const far = reach(l); return p.map((q, i) => undistortOne(l, far, q.x, q.y) ?? fail("BAD_POINTS", `${fn}: point ${i} is outside what this lens can describe.`)); };
const list3 = (fn: string, p: readonly Point3[], min: number) => { if (!Array.isArray(p) || p.length < min) fail("BAD_POINTS", `${fn}: needs ${min} or more points {x, y, z}, got ${Array.isArray(p) ? p.length : show(p)}.`); p.forEach((q, i) => { if (!q || !Number.isFinite(q.x) || !Number.isFinite(q.y) || !Number.isFinite(q.z)) fail("BAD_POINTS", `${fn}: point ${i} must be {x, y, z} with finite numbers.`); }); };

/**
 * Where the camera stood, from points whose place in the scene is known (4 or more, 6 or more is better, not all on one line).
 * `maxError`: how many pixels a point may be off before it is left out (default 0.5% of the picture width).
 */
export function cameraPosition(o: { scene: readonly Point3[]; image: readonly Point[]; lens: Lens; maxError?: number }): CameraPosition {
  const fn = "cameraPosition"; options(fn, o ?? null as never, ["scene", "image", "lens", "maxError"]); const l = lensOf(fn, o.lens); list3(fn, o.scene, 4); pts(fn, o.image, o.scene.length, true); const tol = num(fn, "maxError", o.maxError ?? Math.max(2, o.lens.width * 0.005), 1e-3);
  const r = placeCamera(o.scene.map(p => [p.x, p.y, p.z]), dirs(fn, l, o.image), o.image.map(p => [p.x, p.y]), tol / sq(l[0]! * l[1]!), (x, y) => distort(l, x, y)) ?? fail("BAD_POINTS", `${fn}: no place fits. The points are on one line, too many pairs are wrong, or the lens does not belong to this photo.`);
  return { ...outOf(r.place), camera: p3(centre(r.place)), error: sq(r.sum / r.used.filter(Boolean).length), used: r.used };
}

/**
 * How the second camera stands to the first one, from the same points in both photos (6 or more, 20 or more is better; wrong pairs are found and left out). Take them from `match` of lenscv/features.
 * The place of the first camera is the origin. The distance between the cameras cannot be known from photos alone: `position` has length 1. Multiply it by the real distance to get real sizes.
 */
export function relativePose(o: { first: readonly Point[]; second: readonly Point[]; lens: Lens; secondLens?: Lens; maxError?: number }): RelativePose {
  const fn = "relativePose"; options(fn, o ?? null as never, ["first", "second", "lens", "secondLens", "maxError"]); const l = lensOf(fn, o.lens), m = o.secondLens ? lensOf(fn, o.secondLens) : l; pts(fn, o.first, 6); pts(fn, o.second, o.first.length, true);
  const f = sq(sq(l[0]! * l[1]! * m[0]! * m[1]!)), tol = num(fn, "maxError", o.maxError ?? Math.max(1.5, o.lens.width * 0.0015), 1e-3);
  const r = twoCameras(dirs(fn, l, o.first), dirs(fn, m, o.second), tol / f) ?? fail("BAD_POINTS", `${fn}: the pairs do not fit two photos of one unmoving scene.`), n = r.used.filter(Boolean).length, warnings: RelativePose["warnings"] = [];
  if (r.parallax < 1) warnings.push({ code: "TOO_CLOSE", message: `The two photos were taken from nearly the same place (${r.parallax.toFixed(2)} degrees apart, seen from the thing). Distances will be far off. Step further to the side.` });
  if (n < 15) warnings.push({ code: "FEW_POINTS", message: `Only ${n} pairs agree. Use 20 or more, spread over the picture.` });
  if (r.second > 0.7) warnings.push({ code: "AMBIGUOUS", message: "Another place of the camera fits nearly as well." });
  if (r.flat) warnings.push({ code: "FLAT_SCENE", message: "All pairs lie on one flat thing. Then two places of the camera fit equally well (the second is in `other`). Add points at other distances." });
  return { ...outOf(r.place), ...(r.flat?.length ? { other: outOf(r.flat[0]!) } : {}), used: r.used, parallax: r.parallax, error: sq(r.sum / n) * f, reliable: !warnings.length, warnings };
}

export interface View extends Place { lens: Lens }
export interface ScenePoint extends Point3 {
  /** Typical distance (RMS, in pixels) between where the photos show it and where it would be. */
  error: number;
  /** Angle in degrees between the sight lines. Below 2 the distance is uncertain. */
  angle: number;
}
/** Places in the scene of points seen by two or more cameras. `points[i][k]`: point k in the photo of camera i. null where the lines do not meet in front of the cameras. */
export function triangulate(views: readonly View[], points: readonly (readonly Point[])[]): (ScenePoint | null)[] {
  const fn = "triangulate"; if (!Array.isArray(views) || views.length < 2) fail("BAD_OPTION", `${fn}: needs 2 or more views {lens, rotation, position}, got ${show(views)}.`); if (!Array.isArray(points) || points.length !== views.length) fail("BAD_POINTS", `${fn}: needs one list of points for each view.`);
  const l = views.map(v => lensOf(fn, v?.lens)), P = views.map(v => placeOf(fn, v)); points.forEach((p, i) => pts(fn, p, i ? points[0]!.length : 0, i > 0)); const d = points.map((p, i) => dirs(fn, l[i]!, p)), pr = l.map(q => (x: number, y: number) => distort(q, x, y));
  return points[0]!.map((_, k) => { const r = join(P, d.map(q => q[k]!), points.map(q => [q[k]!.x, q[k]!.y]), pr); return r && { ...p3(r.X), error: sq(r.sum / views.length), angle: widest(P, r.X) }; });
}
function widest(P: readonly RT[], X: V3): number { const u = P.map(p => { const c = centre(p), v = [X[0] - c[0], X[1] - c[1], X[2] - c[2]], n = Math.hypot(...v); return v.map(z => z / n); }); let w = 0; for (let i = 0; i < u.length; i++) for (let j = 0; j < i; j++) w = Math.max(w, 2 * Math.asin(Math.min(1, Math.hypot(...u[i]!.map((v, k) => v - u[j]![k]!)) / 2)) * rad); return w; }
export const distance = (a: Point3, b: Point3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

// ---- two photos side by side ----
interface X { memory: WebAssembly.Memory; __heap_base: WebAssembly.Global; census(...a: number[]): void; cost(...a: number[]): void; smooth(...a: number[]): void; best(...a: number[]): void; median(...a: number[]): void; islands(...a: number[]): void; warp(...a: number[]): void }
export interface DepthMap {
  width: number; height: number;
  /** For each pixel of the left picture, how many pixels further left the right picture shows it. Large = near. NaN = not known (hidden from one camera, or nothing to compare). */
  data: Float32Array<ArrayBuffer>;
  /** Share of the pixels with an answer. */
  known: number;
}
export interface Rectified {
  left: Image; right: Image;
  /** The lens of both new pictures (no bending). */
  lens: Lens;
  /** Distance between the cameras, in the unit of `position`. */
  baseline: number;
  /** Turns directions of the left camera into directions of the new pictures. */
  rotation: number[];
}
/** The point that `depth` found at pixel (x, y) of the left picture of `rectify`, in the unit of the baseline (x right, y down, z away). null where nothing is known. */
export function pointAt(map: DepthMap, pair: Pick<Rectified, "lens" | "baseline">, x: number, y: number): Point3 | null {
  const fn = "pointAt", l = lensOf(fn, pair?.lens), b = num(fn, "baseline", pair.baseline, 1e-12); if (!map || !(map.data instanceof Float32Array) || map.data.length !== map.width * map.height) fail("BAD_OPTION", `${fn}: the first argument must be the result of depth.`); int(fn, "x", x, 0, map.width - 1); int(fn, "y", y, 0, map.height - 1);
  const d = map.data[y * map.width + x]!; if (!(d > 0)) return null; const z = l[0]! * b / d; return { x: (x - l[2]!) * z / l[0]!, y: (y - l[3]!) * z / l[1]!, z };
}

// ---- real lengths of things that do not lie on the paper ----
export type SceneWarningCode = "TOO_CLOSE" | "HIGH_ERROR" | "UNCERTAIN" | "LENS_GUESSED";
export interface MarkedPhoto {
  /** The four corners of the sheet (or card) in this photo, in order around it, from `findSheet` or marked by hand. Any corner may come first. */
  corners: readonly Point[];
  /** The same names mean the same points in every photo. A point must be marked in two or more photos. */
  points: Readonly<Record<string, Point>>;
}
export interface MeasuredPoint extends ScenePoint { /** About how far off this point may be when marks are 1 pixel off, in the unit of the sheet (one standard deviation). */ uncertainty: number }
export interface MeasuredScene {
  /** x and y along the sheet from its first corner, z = height above the sheet, in the unit of the sheet. Use `distance(points.a, points.b)`. */
  points: Record<string, MeasuredPoint>;
  lens: Lens;
  cameras: CameraPosition[];
  /** Typical distance (RMS, in pixels) between the marks and where they would be. */
  error: number;
  reliable: boolean;
  warnings: { code: SceneWarningCode; message: string }[];
}
/**
 * Real places of points, also above the sheet, from two or more photos of the same unmoved scene with a sheet or card of known size in it. Take the photos from different sides (20 to 60 degrees apart), with the same camera and zoom.
 * Without `lens` the focal length is worked out from the sheet: this needs photos taken at a slant.
 */
export function measureScene(o: { photos: readonly MarkedPhoto[]; width: number; height: number; sheet: { width: number; height: number }; lens?: Lens }): MeasuredScene {
  const fn = "measureScene"; options(fn, o ?? null as never, ["photos", "width", "height", "sheet", "lens"]); const W = int(fn, "width", o.width, 8, 65535), H = int(fn, "height", o.height, 8, 65535); if (!o.sheet || typeof o.sheet !== "object") fail("BAD_OPTION", `${fn}: sheet must be {width, height}, got ${show(o.sheet)}.`); const sw = num(fn, "sheet.width", o.sheet.width, 1e-9), sh = num(fn, "sheet.height", o.sheet.height, 1e-9);
  if (!Array.isArray(o.photos) || o.photos.length < 2) fail("BAD_POINTS", `${fn}: needs 2 or more photos {corners, points}, got ${Array.isArray(o.photos) ? o.photos.length : show(o.photos)}.`); const N = o.photos.length, size = Math.max(W, H), given = o.lens ? lensOf(fn, o.lens) : null;
  if (o.lens && (o.lens.width !== W || o.lens.height !== H)) fail("BAD_OPTION", `${fn}: the lens belongs to ${o.lens.width} x ${o.lens.height} pictures, not ${W} x ${H}. Use scaleLens of lenscv/camera.`);
  const names: string[] = []; for (const p of o.photos) { if (!p || typeof p.points !== "object" || !p.points) fail("BAD_POINTS", `${fn}: every photo must be {corners, points}.`); pts(fn, p.corners, 4); pts(fn, p.corners, 4, true); for (const k of Object.keys(p.points)) { pts(fn, [p.points[k]!], 1); if (!names.includes(k)) names.push(k); } }
  for (const k of names) if (o.photos.filter(p => Object.hasOwn(p.points, k)).length < 2) fail("BAD_POINTS", `${fn}: point "${k}" is marked in only one photo. Mark it in two or more.`); if (!names.length) fail("BAD_POINTS", `${fn}: no points are marked.`);
  // clockwise on the screen, so that the sheet is seen from above
  const round = o.photos.map(p => { const c = p.corners.map(q => [q.x, q.y] as V2); let a = 0; c.forEach((q, i) => { const r = c[(i + 1) % 4]!; a += q[0] * r[1] - r[0] * q[1]; }); return a < 0 ? [c[0]!, c[3]!, c[2]!, c[1]!] : c; });
  const flat: V2[] = [[0, 0], [sw, 0], [sw, sh], [0, sh]], marks = names.flatMap((k, j) => o.photos.flatMap((p, v) => { const q = p.points[k]; return Object.hasOwn(p.points, k) && q ? [{ j, v, q: [q.x, q.y] as V2 }] : []; })), lensAt = (f: number): L9 => given ?? [f, f, (W - 1) / 2, (H - 1) / 2, 0, 0, 0, 0, 0];
  const total = (l: L9, P: readonly RT[], X: readonly V3[], turns: readonly number[], e: Float64Array): boolean => { let k = 0; const put = (p: RT, x: ArrayLike<number>, q: V2) => { const s = seen(p, x); if (!s) return false; const w = distort(l, s[0], s[1]); e[k++] = w[0] - q[0]; e[k++] = w[1] - q[1]; return true; }; return P.every((p, v) => flat.every((c, i) => put(p, [c[0], c[1], 0], round[v]![(i + turns[v]!) % 4]!))) && marks.every(m => put(P[m.v]!, X[m.j]!, m.q)); };
  const places = (l: L9, P: readonly RT[], only: readonly number[]): V3[] | null => { const far = reach(l), out: V3[] = []; for (let j = 0; j < names.length; j++) { const m = marks.filter(q => q.j === j && only.includes(q.v)); if (m.length < 2) { out.push([sw / 2, sh / 2, 0]); continue; } const d = m.map(q => undistortOne(l, far, q.q[0], q.q[1])); if (d.some(q => !q)) return null; const r = join(m.map(q => P[q.v]!), d as V2[], m.map(q => q.q), m.map(() => (x: number, y: number) => distort(l, x, y))); if (!r) return null; out.push(r.X); } return out; };
  const m = 8 * N + 2 * marks.length, tries: { sum: number; f: number; P: RT[]; turns: number[] }[] = [], sum2 = (e: Float64Array) => e.reduce((s, v) => s + v * v, 0);
  for (const f of given ? [0] : [0.6, 0.75, 0.95, 1.25, 1.7, 2.5].map(k => k * size)) {
    const l = lensAt(f), pose = round.map(c => [0, 1, 2, 3].map(t => { const r = planePose(l, flat, flat.map((_, i) => c[(i + t) % 4]!)); return r && { p: { R: r.rotation, t: [r.position.x, r.position.y, r.position.z] as V3 }, e: r.error ** 2 * 4 }; }));
    for (const first of [0, 1]) { const a = pose[0]![first]; if (!a) continue; const P = [a.p], turns = [first]; let sum = a.e, ok = true; for (let v = 1; v < N && ok; v++) { let best = Infinity, bt = -1; for (let t = 0; t < 4; t++) { const b = pose[v]![(t + first) % 4]; if (!b) continue; const X = places(l, [...P, b.p], [...P.keys(), v]); if (!X) continue; let s = b.e; for (const q of marks) if (q.v <= v && marks.some(z => z.j === q.j && z.v !== q.v && z.v <= v)) { const z = seen([...P, b.p][q.v]!, X[q.j]!); if (!z) { s = Infinity; break; } const w = distort(l, z[0], z[1]); s += (w[0] - q.q[0]) ** 2 + (w[1] - q.q[1]) ** 2; } if (s < best - 1e-9) { best = s; bt = (t + first) % 4; } } if (bt < 0) { ok = false; break; } P.push(pose[v]![bt]!.p); turns.push(bt); sum += best; } if (ok) tries.push({ sum, f, P, turns }); }
  }
  tries.sort((a, b) => a.sum - b.sum); let best: { r: NonNullable<ReturnType<typeof minimize>>; P: RT[]; turns: number[] } | null = null; const F = given ? 0 : 1, n = F + 6 * N + 3 * names.length, scale = Math.max(sw, sh);
  const open = (x: readonly number[], P: readonly RT[]) => ({ l: lensAt(F ? Math.exp(x[0]!) : 0), P: P.map((p, v) => { const o = F + 6 * v; return { R: mul(turn(x, o), p.R), t: [p.t[0] + x[o + 3]!, p.t[1] + x[o + 4]!, p.t[2] + x[o + 5]!] as V3 }; }), X: names.map((_, j) => { const o = F + 6 * N + 3 * j; return [x[o]!, x[o + 1]!, x[o + 2]!] as V3; }) });
  for (const t of tries.slice(0, 5)) { const X = places(lensAt(t.f), t.P, t.P.map((_, v) => v)); if (!X) continue; const x0 = [...(F ? [Math.log(t.f)] : []), ...new Array<number>(6 * N).fill(0), ...X.flat()], r = minimize(x0, m, (x, e) => { const q = open(x, t.P); return (given || Math.abs(x[0]! - Math.log(size)) < 3) && total(q.l, q.P, q.X, t.turns, e); }, i => i < F ? 1e-6 : i < F + 6 * N && (i - F) % 6 < 3 ? 1e-6 : scale * 1e-6, 80); if (r && (!best || r.sum < best.r.sum)) best = { r, P: t.P, turns: t.turns }; }
  if (!best) return fail("BAD_POINTS", `${fn}: the marks do not fit one unmoved scene with this sheet in it.`);
  const { l, P, X } = open(best.r.x, best.P), noise = Math.max(1, best.r.sum / Math.max(1, m - n)), points: Record<string, MeasuredPoint> = {}, e = new Float64Array(m); total(l, P, X, best.turns, e); const cov = (i: number) => { const b = new Float64Array(n); b[i] = 1; const A = best!.r.A.slice(); return solve(A, b, n) ? b[i]! * noise : Infinity; };
  const warnings: MeasuredScene["warnings"] = [], error = sq(best.r.sum / (m / 2)), warn = (code: SceneWarningCode, message: string) => { warnings.push({ code, message }); };
  names.forEach((k, j) => { const x = X[j]!, V = marks.filter(q => q.j === j).map(q => P[q.v]!), o = F + 6 * N + 3 * j; let s = 0; marks.forEach((q, i) => { if (q.j === j) s += e[8 * N + 2 * i]! ** 2 + e[8 * N + 2 * i + 1]! ** 2; }); Object.defineProperty(points, k, { enumerable: true, configurable: true, writable: true, value: { x: x[0], y: x[1], z: -x[2], error: sq(s / V.length), angle: widest(V, x), uncertainty: sq(cov(o) + cov(o + 1) + cov(o + 2)) } }); });
  const all = Object.values(points), ang = Math.min(...all.map(p => p.angle)), unsure = Math.max(...all.map(p => p.uncertainty));
  if (ang < 8) warn("TOO_CLOSE", `Some points are seen from nearly the same direction (${ang.toFixed(1)} degrees apart). Take the photos from sides 20 to 60 degrees apart.`);
  if (error > Math.max(2, size / 800)) warn("HIGH_ERROR", `The marks are off by ${error.toFixed(1)} pixels. Check that the same points are marked, that nothing moved, and that the sheet is flat and has the size given.`);
  if (unsure > 0.02 * scale) warn("UNCERTAIN", `Some points may be off by ${unsure.toPrecision(2)} or more. Take more photos, from more different sides.`);
  if (F && sq(cov(0)) > 0.05) warn("LENS_GUESSED", "The photos do not tell the focal length well. Take them at a slant (30 to 60 degrees), or pass `lens` from calibrate.");
  return { points, lens: { width: W, height: H, fx: l[0]!, fy: l[1]!, cx: l[2]!, cy: l[3]!, distortion: l.slice(4) as unknown as Lens["distortion"] }, cameras: P.map((p, v) => { let s = 0; for (let i = 0; i < 8; i++) s += e[8 * v + i]! ** 2; const c = centre(p), t: Place = { rotation: p.R.map((z, i) => i % 3 === 2 ? -z : z), position: p3(p.t) }; return { ...t, camera: { x: c[0], y: c[1], z: -c[2] }, error: sq(s / 4), used: [true, true, true, true] }; }), error, reliable: !warnings.length, warnings };
}

export class Stereo {
  /** @internal */ readonly x: X;
  /** @internal use `loadStereo()` */
  constructor(x: WebAssembly.Exports) { this.x = x as never; }
  #room(sizes: number[]): { at: number[]; heap: Uint8Array<ArrayBuffer> } {
    let e = Math.ceil(Number(this.x.__heap_base.value) / 16) * 16; const at = sizes.map(n => { const p = e; e += n + 47 & ~15; return p; }), m = this.x.memory, more = e - m.buffer.byteLength, need = sizes.reduce((s, n) => s + n + 48, e - e);
    if (need > 3e9) fail("OUT_OF_MEMORY", `This needs about ${Math.ceil(need / 1048576)} MB of working memory. Use smaller pictures or a smaller range.`);
    if (more > 0) try { m.grow(Math.ceil(more / 65536)); } catch { fail("OUT_OF_MEMORY", `This needs about ${Math.ceil(need / 1048576)} MB of working memory, which is not available. Use smaller pictures or a smaller range.`); }
    return { at, heap: new Uint8Array(m.buffer as ArrayBuffer) };
  }

  /** Turn both photos so that the same thing is on the same row in both. `second`: how the second camera stands to the first (from `relativePose`, or measured). The second camera must stand to the right of the first. */
  rectify(first: ImageLike, second: ImageLike, o: { lens: Lens; secondLens?: Lens; second: Place }): Rectified {
    const fn = "rectify"; options(fn, o ?? null as never, ["lens", "secondLens", "second"]); const a = source(fn, first), b = source(fn, second), l = lensOf(fn, o.lens), m = o.secondLens ? lensOf(fn, o.secondLens) : l, p = placeOf(fn, o.second); if (a.w !== b.w || a.h !== b.h || a.c !== b.c) fail("BAD_IMAGE", `${fn}: both pictures must have the same size and kind.`); if (o.lens.width !== a.w || o.lens.height !== a.h) fail("BAD_OPTION", `${fn}: the lens belongs to ${o.lens.width} x ${o.lens.height} pictures, not ${a.w} x ${a.h}.`);
    const c = centre(p), len = Math.hypot(...c); if (!(len > 0)) fail("BAD_OPTION", `${fn}: both cameras stand at the same place.`); const x = unit(c), z = unit([p.R[6]!, p.R[7]!, p.R[8]! + 1]), y = unit(cross(z, x)), n = cross(x, y); if (!(x[0] > 0.5)) fail("BAD_OPTION", x[0] < -0.5 ? `${fn}: the second camera stands to the left of the first. Give the photos the other way round.` : `${fn}: the cameras do not stand side by side, so the photos cannot be lined up.`);
    const Rn = [...x, ...y, ...n], back = flip(Rn), w = a.w, h = a.h, f = sq(sq(l[0]! * l[1]! * m[0]! * m[1]!)), mid = (R: number[], k: L9): V2 => { const d = undistortOne(k, reach(k), (w - 1) / 2, (h - 1) / 2) ?? [0, 0], q = apply({ R, t: [0, 0, 0] }, [d[0], d[1], 1]); return [q[0] / q[2], q[1] / q[2]]; }, u = mid(Rn, l), v = mid(mul(Rn, flip(p.R)), m), cx = (w - 1) / 2 - f * (u[0] + v[0]) / 2, cy = (h - 1) / 2 - f * (u[1] + v[1]) / 2;
    const { at: [S, M, K, O], heap } = this.#room([w * h * a.c, 72, 72, w * h * a.c]) as { at: [number, number, number, number]; heap: Uint8Array<ArrayBuffer> }, one = (s: typeof a, R: number[], k: L9): Image => { heap.set(s.d, S); new Float64Array(heap.buffer, M, 9).set(mul(R, [1 / f, 0, -cx / f, 0, 1 / f, -cy / f, 0, 0, 1])); new Float64Array(heap.buffer, K, 9).set(k); this.x.warp(S, w, h, a.c, M, K, O, w, h); return { width: w, height: h, channels: a.c, data: new Uint8ClampedArray(heap.buffer.slice(O, O + w * h * a.c)) }; };
    return { left: one(a, back, l), right: one(b, mul(p.R, back), m), lens: { width: w, height: h, fx: f, fy: f, cx, cy, distortion: [0, 0, 0, 0, 0] }, baseline: len, rotation: Rn };
  }
  /**
   * How far away everything is, from two pictures taken side by side and lined up with `rectify` (the same thing is on the same row in both).
   * `min`, `range`: which shifts to look for, in pixels (default 0 and 1/8 of the width, at least 64). `strict`: 0 gives more answers, 1 fewer but surer ones (default 0.5).
   */
  depth(left: ImageLike, right: ImageLike, o: { min?: number; range?: number; strict?: number } = {}): DepthMap {
    const fn = "depth"; options(fn, o, ["min", "range", "strict"]); const a = source(fn, left), b = source(fn, right), w = a.w, h = a.h, n = w * h; if (b.w !== w || b.h !== h) fail("BAD_IMAGE", `${fn}: both pictures must have the same size, got ${w} x ${h} and ${b.w} x ${b.h}.`);
    const lo = int(fn, "min", o.min ?? 0, -w, w), D = Math.ceil(int(fn, "range", o.range ?? Math.max(64, w >> 3), 1, 1024) / 16) * 16, st = num(fn, "strict", o.strict ?? 0.5, 0, 1), gray = (s: typeof a) => { if (s.c === 1) return s.d; const g = new Uint8Array(n); for (let i = 0; i < n; i++) g[i] = 77 * s.d[4 * i]! + 150 * s.d[4 * i + 1]! + 29 * s.d[4 * i + 2]! + 128 >> 8; return g; };
    const { at, heap } = this.#room([n, n, 8 * n, 8 * n, n * D, 2 * n * D, 8 * (w + 2) * (D + 33), 4 * n, 8 * n]), [A, B, P, Q, C, S, T, R, F] = at as [number, number, number, number, number, number, number, number, number], x = this.x;
    heap.set(gray(a), A); heap.set(gray(b), B); x.census(A, w, h, P); x.census(B, w, h, Q);
    x.cost(P, Q, A, B, w, h, lo, D, C, 10); x.smooth(C, A, w, h, D, S, T, 20, 100, 24); x.best(S, w, h, lo, D, F, Math.round(st * 6), 1.5, R); x.median(F, w, h, R); x.islands(R, w, h, Math.round(200 * st), 1, F);
    const data = new Float32Array(heap.buffer.slice(R, R + 4 * n)); let k = 0; for (let i = 0; i < n; i++) if (data[i]! < -1e8) data[i] = NaN; else k++; return { width: w, height: h, data, known: k / n };
  }
}
/** Load the part for several photos. Call it once and keep the result. */
export async function loadStereo(): Promise<Stereo> { return new Stereo((await WebAssembly.instantiate(Uint8Array.from(atob(stereoBase64), c => c.charCodeAt(0)))).instance.exports); }

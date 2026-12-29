// Lenses and cameras: find a chessboard, work out how a lens bends the picture, straighten it, and find where a flat thing is.
import { cameraBase64 } from "./camera-wasm.js";
import { fail, int, num, options, pts, show, source, type Image, type ImageLike, type Point } from "./base.js";
import { boardIn, type Board } from "./board.js";
import { calibrateViews, distort, planePose, reach, undistortOne, type Pose } from "./lens.js";
import { lensOf, type Lens } from "./lens-input.js";
export { LensCVError } from "./base.js";
export type { ErrorCode, Image, ImageLike, Point } from "./base.js";
export type { Board } from "./board.js";
export type { Pose } from "./lens.js";
export type { Lens } from "./lens-input.js";

export type CalibrationWarningCode = "TOO_FEW_VIEWS" | "VIEWS_ALIKE" | "EDGES_NOT_COVERED" | "HIGH_ERROR" | "ODD_VIEW";
export interface Calibration {
  lens: Lens;
  /** Typical distance (RMS, in pixels) between the corners found and where the lens says they should be. Below about 0.5 is good. */
  error: number;
  /** For each view, its own error and where the board was. */
  views: { error: number; pose: Pose }[];
  /** How sure `fx` and `fy` are, in percent (one standard deviation). */
  focalUncertainty: number;
  /** false when there is any warning. */
  reliable: boolean;
  warnings: { code: CalibrationWarningCode; message: string; view?: number }[];
}

/** The same lens for pictures of another size (same camera, same proportions, only shrunk or enlarged). */
export function scaleLens(lens: Lens, o: { width: number; height: number }): Lens {
  const fn = "scaleLens"; lensOf(fn, lens); options(fn, o ?? null as never, ["width", "height"]);
  const w = int(fn, "width", o.width, 1, 65535), h = int(fn, "height", o.height, 1, 65535), a = w / lens.width, b = h / lens.height;
  if (Math.abs(a / b - 1) > 0.01) fail("BAD_OPTION", `${fn}: ${w} x ${h} does not have the proportions of ${lens.width} x ${lens.height}. A cropped or turned picture needs its own lens.`);
  return { width: w, height: h, fx: lens.fx * a, fy: lens.fy * b, cx: (lens.cx + 0.5) * a - 0.5, cy: (lens.cy + 0.5) * b - 0.5, distortion: lens.distortion };
}

/** Where points of the photo would be without the bending. The result uses the same focal length and middle (`fit: "same"` of `undistort`). */
export function undistortPoints(points: readonly Point[], lens: Lens): Point[] {
  const fn = "undistortPoints", l = lensOf(fn, lens), far = reach(l); pts(fn, points, 0);
  return points.map((p, i) => { const q = undistortOne(l, far, p.x, p.y) ?? fail("BAD_POINTS", `${fn}: point ${i} is outside what this lens can describe.`); return { x: q[0] * l[0]! + l[2]!, y: q[1] * l[1]! + l[3]! }; });
}
/** The opposite of `undistortPoints`. */
export function distortPoints(points: readonly Point[], lens: Lens): Point[] {
  const fn = "distortPoints", l = lensOf(fn, lens); pts(fn, points, 0);
  return points.map(p => { const q = distort(l, (p.x - l[2]!) / l[0]!, (p.y - l[3]!) / l[1]!); return { x: q[0], y: q[1] }; });
}

/**
 * Work out the lens from photos of a flat chessboard, seen from different sides. Use 10 or more photos, tilt the board 20 to 45 degrees in different directions, and let it reach the edges of the picture.
 * `square`: side of one square, in any unit. The distances in `views` come out in that unit.
 * `terms`: 2 (default) or 3 numbers for the bending along the radius. Take 3 only for wide lenses with many photos.
 */
export function calibrate(boards: readonly Board[], o: { width: number; height: number; square?: number; terms?: 2 | 3 }): Calibration {
  const fn = "calibrate"; options(fn, o ?? null as never, ["width", "height", "square", "terms"]);
  const width = int(fn, "width", o.width, 8, 65535), height = int(fn, "height", o.height, 8, 65535), sq = num(fn, "square", o.square ?? 1, 1e-9), terms = int(fn, "terms", o.terms ?? 2, 2, 3);
  if (!Array.isArray(boards) || boards.length < 2) fail("BAD_POINTS", `${fn}: needs the boards of at least 2 photos (10 or more is better), got ${Array.isArray(boards) ? boards.length : show(boards)}.`);
  const views = boards.map((b, i) => {
    if (!b || typeof b !== "object") fail("BAD_POINTS", `${fn}: board ${i} is ${show(b)}. findBoard returns null when it finds no board: leave those photos out.`);
    int(fn, `boards[${i}].columns`, b.columns, 3, 1000); int(fn, `boards[${i}].rows`, b.rows, 3, 1000); pts(fn, b.points, b.columns * b.rows, true);
    return { object: b.points.map((_, k) => [k % b.columns * sq, Math.floor(k / b.columns) * sq] as [number, number]), image: b.points.map(p => [p.x, p.y] as [number, number]) };
  });
  const r = calibrateViews(views, width, height, terms) ?? fail("BAD_POINTS", `${fn}: these photos do not tell the lens. Tilt the board in different directions, not only straight on.`);
  const warnings: Calibration["warnings"] = [], warn = (code: CalibrationWarningCode, message: string, view?: number) => { warnings.push(view === undefined ? { code, message } : { code, message, view }); };
  if (views.length < 5) warn("TOO_FEW_VIEWS", `Only ${views.length} photos were used. Use 10 or more.`);
  if (r.focal > 1) warn("VIEWS_ALIKE", "The focal length is not certain. Add photos with the board tilted 20 to 45 degrees in different directions.");
  const across = Math.hypot(width, height) / 2, seen = Math.max(...views.flatMap(v => v.image.map(p => Math.hypot(p[0] - (width - 1) / 2, p[1] - (height - 1) / 2)))) / across;
  if (seen < 0.7) warn("EDGES_NOT_COVERED", "The board never came near the corners of the picture, so the bending there is a guess. Add photos with the board close to each corner.");
  const typical = r.errors.slice().sort((a, b) => a - b)[views.length >> 1]!;
  r.errors.forEach((e, i) => { if (e > 3 * typical && e > 0.3) warn("ODD_VIEW", `Photo ${i} does not agree with the others (${e.toFixed(2)} pixels). Leave it out: it may be blurred, or the board was not flat.`, i); });
  if (r.error > Math.max(1, across / 1000)) warn("HIGH_ERROR", `The corners are off by ${r.error.toFixed(2)} pixels. The board may not be flat, or the zoom or focus changed between the photos.`);
  const [fx, fy, cx, cy, ...d] = r.lens;
  return { lens: { width, height, fx: fx!, fy: fy!, cx: cx!, cy: cy!, distortion: d as unknown as Lens["distortion"] }, error: r.error, views: r.errors.map((error, i) => ({ error, pose: r.poses[i]! })), focalUncertainty: r.focal, reliable: !warnings.length, warnings };
}

/**
 * Where a flat thing is, seen from the camera. `object`: points on the thing (x, y in your unit), `image`: the same points in the photo, 4 or more.
 * Works for a photo that is not straightened. For one that is, pass the `lens` that `undistort` returned.
 */
export function estimatePose(o: { object: readonly Point[]; image: readonly Point[]; lens: Lens }): Pose {
  const fn = "estimatePose"; options(fn, o ?? null as never, ["object", "image", "lens"]); const l = lensOf(fn, o.lens);
  pts(fn, o.object, 4); pts(fn, o.image, o.object.length, true);
  return planePose(l, o.object.map(p => [p.x, p.y]), o.image.map(p => [p.x, p.y])) ?? fail("BAD_POINTS", `${fn}: the points are on one line, or do not fit a flat thing in front of the camera.`);
}

export class Camera {
  readonly #x: { memory: WebAssembly.Memory; __heap_base: WebAssembly.Global; undistort(...a: number[]): void };
  /** @internal use `loadCamera()` */
  constructor(x: WebAssembly.Exports) { this.#x = x as never; }

  /**
   * Find a chessboard and its inner corners (where four squares meet), with sub-pixel precision. null when there is none.
   * Leave out `columns` and `rows` to take whatever board is there; give both (numbers of inner corners, not of squares) to accept only that board.
   * Corners are row by row, starting near the top-left of the photo.
   */
  findBoard(image: ImageLike, o: { columns?: number; rows?: number } = {}): Board | null {
    const fn = "findBoard", s = source(fn, image); options(fn, o, ["columns", "rows"]);
    if ((o.columns === undefined) !== (o.rows === undefined)) fail("BAD_OPTION", `${fn}: give both columns and rows, or neither.`);
    if (o.columns !== undefined) { int(fn, "columns", o.columns, 3, 1000); int(fn, "rows", o.rows!, 3, 1000); }
    return boardIn(s.d, s.w, s.h, s.c, o.columns, o.rows);
  }

  /**
   * Straighten the bending of the lens: lines that are straight in reality become straight in the picture.
   * `fit: "same"` (default) keeps the scale in the middle, so a wide lens loses some of the edges. `fit: "all"` shrinks the picture so that nothing is lost; use it before `measureOnSheet`.
   * `outside`: what to put where the photo has nothing: `"black"` (0, default for "same") or `"edge"`, which goes on with the color of the nearest edge (default for "all", so that no false dark border appears).
   * The returned `lens` belongs to the new picture and has no bending.
   */
  undistort(image: ImageLike, lens: Lens, o: { fit?: "same" | "all"; outside?: "black" | "edge" } = {}): Image & { lens: Lens } {
    const fn = "undistort", { w, h, c, d } = source(fn, image), l = lensOf(fn, lens); options(fn, o, ["fit", "outside"]);
    const fit = o.fit ?? "same"; if (fit !== "same" && fit !== "all") fail("BAD_OPTION", `${fn}: fit must be "same" or "all", got ${show(fit)}.`);
    const outside = o.outside ?? (fit === "all" ? "edge" : "black"); if (outside !== "black" && outside !== "edge") fail("BAD_OPTION", `${fn}: outside must be "black" or "edge", got ${show(outside)}.`);
    if (w !== lens.width || h !== lens.height) fail("BAD_OPTION", `${fn}: the image is ${w} x ${h}, but the lens is for ${lens.width} x ${lens.height}. For the same photo in another size use scaleLens(lens, {width: ${w}, height: ${h}}).`);
    const far = reach(l), to = l.slice(0, 4);
    if (fit === "all") {
      let mx = 0, my = 0; const at = (x: number, y: number) => { const q = undistortOne(l, far, x, y); if (q) { mx = Math.max(mx, Math.abs(q[0])); my = Math.max(my, Math.abs(q[1])); } };
      for (let i = 0; i <= 64; i++) { const x = (w - 1) * i / 64, y = (h - 1) * i / 64; at(x, 0); at(x, h - 1); at(0, y); at(w - 1, y); }
      const k = Math.min((w - 1) / 2 / (mx * l[0]!), (h - 1) / 2 / (my * l[1]!));
      if (!(k > 0.05)) fail("BAD_OPTION", `${fn}: this lens cannot be flattened with fit "all" (the edges would be stretched without end). Use fit "same".`);
      to[0]! *= k; to[1]! *= k; to[2] = (w - 1) / 2; to[3] = (h - 1) / 2;
    }
    const n = w * h * c, x = this.#x, i = Math.ceil(Number(x.__heap_base.value) / 16) * 16, out = i + n + 16 & ~15, m = out + n + 16 & ~15, more = m + 136 - x.memory.buffer.byteLength;
    if (more > 0) try { x.memory.grow(Math.ceil(more / 65536)); } catch { fail("OUT_OF_MEMORY", `${fn}: this image needs about ${Math.ceil(m / 1048576)} MB of working memory, which is not available. Use a smaller image.`); }
    new Uint8Array(x.memory.buffer).set(d, i); new Float64Array(x.memory.buffer, m, 15).set([...l, ...to, far * far, +(outside === "edge")]);
    x.undistort(i, w, h, c, out, w, h, m);
    return { width: w, height: h, channels: c, data: new Uint8ClampedArray((x.memory.buffer as ArrayBuffer).slice(out, out + n)), lens: { width: w, height: h, fx: to[0]!, fy: to[1]!, cx: to[2]!, cy: to[3]!, distortion: [0, 0, 0, 0, 0] } };
  }
}

/** Load the camera part. Call it once and keep the result. */
export async function loadCamera(): Promise<Camera> {
  return new Camera((await WebAssembly.instantiate(Uint8Array.from(atob(cameraBase64), c => c.charCodeAt(0)))).instance.exports);
}

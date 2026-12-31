// Between machine learning models and the rest: photo to numbers for the model, and the model's answer to boxes, masks, points, numbers and counts.
import { fail, int, num, options, pts, show, source, type Image, type ImageLike, type Point, type Rect } from "./base.js";
export { LensCVError } from "./base.js";
export type { ErrorCode, Image, ImageLike, Point, Rect } from "./base.js";

/** A thing a model found. The box is in pixels of the photo. */
export interface Detection extends Rect {
  /** Name, or the number as text when no `labels` were given. */
  label: string;
  /** 0 to 1. */
  score: number;
  /** For models that find body points and the like. */
  points?: { x: number; y: number; score: number }[];
  /** For models that cut things out: pass the detection to `maskOf`. */
  cutout?: Cutout;
}
/** What `maskOf` needs from the model. Pass it on as it is. */ export interface Cutout { parts: Float32Array; tensor: Tensor; fit: Fit }
/** What runtimes such as ONNX Runtime Web give and take. */
export interface Tensor { data: ArrayLike<number | bigint>; dims?: readonly number[]; shape?: readonly number[] }
/** How the photo was laid into the model's picture. */
export interface Fit { /** Photo size. */ width: number; height: number; /** Model picture size. */ modelWidth: number; modelHeight: number; scaleX: number; scaleY: number; left: number; top: number }
export interface Prepared { data: Float32Array<ArrayBuffer> | Uint8Array<ArrayBuffer>; /** For example [1, 3, 640, 640]. */ dims: number[]; fit: Fit }
export interface TensorOptions {
  /** The size the model wants. */
  width: number; height: number;
  /** "pad" (default) keeps the proportions and fills the rest, "stretch" does not keep them, "crop" keeps them and cuts the edges off. */
  fit?: "pad" | "stretch" | "crop";
  /** Where the photo lies when padded: "center" (default) or "corner" (top left). */
  place?: "center" | "corner";
  /** Gray value (0 to 255) of the filled rest, default 114. */
  fill?: number;
  layout?: "nchw" | "nhwc"; order?: "rgb" | "bgr"; type?: "float32" | "uint8";
  /** Each value becomes (value * scale - mean) / std. Defaults: 1/255, 0, 1. */
  scale?: number; mean?: number | readonly number[]; std?: number | readonly number[];
}
const { min, max, floor, exp, hypot } = Math, choice = <T extends string>(fn: string, name: string, v: T | undefined, all: readonly T[]): T => v === undefined ? all[0]! : all.includes(v) ? v : fail("BAD_OPTION", `${fn}: ${name} must be one of ${all.map(show).join(", ")}, got ${show(v)}.`);

/** Make a photo ready for a model. The result fits `new ort.Tensor("float32", r.data, r.dims)`. Pass the result on to `readDetections`, so that the boxes come back in pixels of the photo. */
export function toTensor(image: ImageLike, o: TensorOptions): Prepared {
  const fn = "toTensor", s = source(fn, image); options(fn, o ?? null as never, ["width", "height", "fit", "place", "fill", "layout", "order", "type", "scale", "mean", "std"]);
  const W = int(fn, "width", o.width, 1, 16384), H = int(fn, "height", o.height, 1, 16384), how = choice(fn, "fit", o.fit, ["pad", "stretch", "crop"]), place = choice(fn, "place", o.place, ["center", "corner"]), nchw = choice(fn, "layout", o.layout, ["nchw", "nhwc"]) === "nchw", bgr = choice(fn, "order", o.order, ["rgb", "bgr"]) === "bgr", bytes = choice(fn, "type", o.type, ["float32", "uint8"]) === "uint8", fill = num(fn, "fill", o.fill ?? 114, 0, 255);
  const three = (name: "mean" | "std", d: number) => { const v = o[name] ?? d, a = typeof v === "number" ? [v, v, v] : v; if (!Array.isArray(a) || a.length !== 3) fail("BAD_OPTION", `${fn}: ${name} must be a number or three numbers, got ${show(v)}.`); return a.map((x, i) => num(fn, `${name}[${i}]`, x)); }, k = num(fn, "scale", o.scale ?? (bytes ? 1 : 1 / 255)), mean = three("mean", 0), std = three("std", 1); if (std.includes(0)) fail("BAD_OPTION", `${fn}: std must not be 0.`);
  let w = W, h = H, left = 0, top = 0; if (how !== "stretch") { const r = (how === "pad" ? min : max)(W / s.w, H / s.h); w = max(1, Math.round(s.w * r)); h = max(1, Math.round(s.h * r)); if (how === "crop" || place === "center") { left = Math.round((W - w) / 2 - 0.1); top = Math.round((H - h) / 2 - 0.1); } }
  const n = W * H, out = bytes ? new Uint8Array(3 * n) : new Float32Array(3 * n), sx = s.w / w, sy = s.h / h, c = s.c, d = s.d, xs = new Int32Array(2 * W), xf = new Float32Array(W), x0 = max(0, left), x1 = min(W, left + w); for (let x = x0; x < x1; x++) { const u = min(s.w - 1, max(0, (x - left + 0.5) * sx - 0.5)), a = floor(u); xs[2 * x] = a * c; xs[2 * x + 1] = min(s.w - 1, a + 1) * c; xf[x] = u - a; }
  for (let ch = 0; ch < 3; ch++) {
    const q = bgr ? 2 - ch : ch, from = c === 1 ? 0 : q, z = k / std[ch]!, b = -mean[ch]! / std[ch]!, step = nchw ? 1 : 3, start = nchw ? ch * n : ch, round = bytes ? 0.5 : 0; for (let i = 0, p = start; i < n; i++, p += step) out[p] = fill * z + b + round;
    for (let y = max(0, top); y < min(H, top + h); y++) { const v = min(s.h - 1, max(0, (y - top + 0.5) * sy - 0.5)), a = floor(v), f = v - a, A = a * s.w * c + from, B = min(s.h - 1, a + 1) * s.w * c + from; for (let x = x0, p = start + (y * W + x0) * step; x < x1; x++, p += step) { const i = xs[2 * x]!, j = xs[2 * x + 1]!, e = xf[x]!, t = d[A + i]! + (d[A + j]! - d[A + i]!) * e, u = d[B + i]! + (d[B + j]! - d[B + i]!) * e; out[p] = (t + (u - t) * f) * z + b + round; } }
  }
  return { data: out, dims: nchw ? [1, 3, H, W] : [1, H, W, 3], fit: { width: s.w, height: s.h, modelWidth: W, modelHeight: H, scaleX: w / s.w, scaleY: h / s.h, left, top } };
}

const iou = (a: Rect, b: Rect): number => { const w = min(a.x + a.width, b.x + b.width) - max(a.x, b.x), h = min(a.y + a.height, b.y + b.height) - max(a.y, b.y); if (w <= 0 || h <= 0) return 0; const i = w * h; return i / (a.width * a.height + b.width * b.height - i); };
/** Of boxes that lie over each other by more than `overlap` (0 to 1, default 0.45), keep only the surest. `acrossLabels`: also when the names differ. Returns the surest first. */
export function removeOverlaps<T extends Detection>(detections: readonly T[], o: { overlap?: number; acrossLabels?: boolean } = {}): T[] {
  const fn = "removeOverlaps"; options(fn, o, ["overlap", "acrossLabels"]); const lim = num(fn, "overlap", o.overlap ?? 0.45, 0, 1); list(fn, detections); const out: T[] = [];
  for (const d of [...detections].sort((a, b) => b.score - a.score)) if (!out.some(k => (o.acrossLabels || k.label === d.label) && iou(k, d) > lim)) out.push(d);
  return out;
}
function list(fn: string, d: readonly Detection[]): void { if (!Array.isArray(d)) fail("BAD_OPTION", `${fn}: needs a list of detections, got ${show(d)}.`); d.forEach((v, i) => { if (!v || ![v.x, v.y, v.width, v.height, v.score].every(Number.isFinite) || typeof v.label !== "string") fail("BAD_OPTION", `${fn}: detection ${i} must be {x, y, width, height, label, score}. Results of transformers.js, MediaPipe or coco-ssd go through fromResults first.`); }); }

export type ModelFormat = "yolo" | "yolo-objectness" | "yolox" | "boxes" | "detr" | "rt-detr";
export interface ReadOptions {
  /** The result of `toTensor` (or its `fit`). */
  prepared: Prepared | { fit: Fit };
  /** Usually found out from the shape. "yolo": v8, v9, 11. "yolo-objectness": v5, v7. "yolox". "boxes": rows of x1, y1, x2, y2, score, label (v10, 26, and models that already removed overlaps). "detr", "rt-detr": scores and boxes apart. */
  format?: ModelFormat;
  /** Names in the order of the model. */
  labels?: readonly string[];
  /** Default 0.25. */
  minScore?: number;
  /** Default 0.45; not used for "boxes" and DETR, which have no doubles. */
  overlap?: number;
  /** How many points each thing has (17 for the usual body models). */
  points?: number;
}
const dimsOf = (t: Tensor): number[] => [...(t.dims ?? t.shape ?? [])], isTensor = (t: unknown): t is Tensor => !!t && typeof t === "object" && "data" in t && typeof (t as Tensor).data === "object" && dimsOf(t as Tensor).length > 0;

/** The model's answer as detections in pixels of the photo, surest first. `output`: one tensor, or all of them as the runtime returned them ({name: tensor}). */
export function readDetections(output: Tensor | readonly Tensor[] | Readonly<Record<string, Tensor>>, o: ReadOptions): Detection[] {
  const fn = "readDetections"; options(fn, o ?? null as never, ["prepared", "format", "labels", "minScore", "overlap", "points"]); const fit = o.prepared?.fit; if (!fit || !(fit.scaleX > 0) || !(fit.modelWidth > 0)) fail("BAD_OPTION", `${fn}: prepared must be the result of toTensor.`);
  const all = isTensor(output) ? [output] : Object.values((output ?? {}) as Record<string, Tensor>).filter(isTensor); if (!all.length) fail("BAD_OPTION", `${fn}: expected the tensors of the model, {data, dims}, got ${show(output)}.`);
  const names = o.labels, least = num(fn, "minScore", o.minScore ?? 0.25, 0, 1), P = int(fn, "points", o.points ?? 0, 0, 1000), out: Detection[] = [], name = (i: number) => names?.[i] ?? String(i), asked = choice(fn, "format", o.format, [undefined as never, "yolo", "yolo-objectness", "yolox", "boxes", "detr", "rt-detr"]) as ModelFormat | undefined;
  const add = (x1: number, y1: number, x2: number, y2: number, label: number, score: number): Detection => { const X = (v: number) => min(fit.width, max(0, (v - fit.left) / fit.scaleX)), Y = (v: number) => min(fit.height, max(0, (v - fit.top) / fit.scaleY)), x = X(x1), y = Y(y1), d: Detection = { x, y, width: X(x2) - x, height: Y(y2) - y, label: name(label), score }; if (d.width > 0 && d.height > 0) out.push(d); return d; };
  const squeeze = (t: Tensor) => { const d = dimsOf(t); while (d.length > 2 && d[0] === 1) d.shift(); return { d, v: t.data as ArrayLike<number> }; };
  const bad = (why: string): never => fail("BAD_OPTION", `${fn}: ${why} The shapes are ${all.map(t => `[${dimsOf(t)}]`).join(" and ")}. Pass \`format\`, and \`labels\` with all names of the model.`);
  // scores and boxes apart
  const two = all.map(squeeze), boxes = two.find(t => t.d.length === 2 && t.d[1] === 4), logits = two.find(t => t !== boxes && t.d.length === 2 && t.d[0] === boxes?.d[0]);
  if (asked === "detr" || asked === "rt-detr" || !asked && boxes && logits) {
    if (!boxes || !logits) return bad("DETR models give one tensor of scores and one of boxes."); const [n, C] = logits.d as [number, number], soft = asked ? asked === "detr" : !names || C === names.length + 1;
    for (let i = 0; i < n; i++) { let b = 0, s = -Infinity, sum = 0; for (let c = 0; c < C; c++) { const v = logits.v[i * C + c]!; if (soft) sum += exp(v); if ((!soft || c < C - 1) && v > s) { s = v; b = c; } } const p = soft ? exp(s) / sum : 1 / (1 + exp(-s)); if (p < least) continue; const [x, y, w, h] = [0, 1, 2, 3].map(k => boxes.v[4 * i + k]!) as [number, number, number, number]; add((x - w / 2) * fit.modelWidth, (y - h / 2) * fit.modelHeight, (x + w / 2) * fit.modelWidth, (y + h / 2) * fit.modelHeight, b, p); }
    return out.sort((a, b) => b.score - a.score);
  }
  const main = two.find(t => t.d.length === 2) ?? bad("No tensor looks like boxes."), proto = all.find(t => { const d = dimsOf(t); return d.length === 4 && d[0] === 1; }), [r, c] = main.d as [number, number], v = main.v;
  if (asked === "boxes" || !asked && c >= 6 && c <= 7 && r <= 1000 || !asked && c === 6) { for (let i = 0; i < r; i++) { const q = i * c + (c === 7 ? 1 : 0), s = c === 7 ? v[q + 5]! : v[q + 4]!, l = c === 7 ? v[q + 4]! : v[q + 5]!; if (s >= least) add(v[q]!, v[q + 1]!, v[q + 2]!, v[q + 3]!, Math.round(l), s); } return out.sort((a, b) => b.score - a.score); }
  // one row per place in the picture; the longer side counts the places
  const strides = [8, 16, 32], cells = strides.reduce((s, k) => s + Math.ceil(fit.modelWidth / k) * Math.ceil(fit.modelHeight / k), 0), byColumn = r < c, n = byColumn ? c : r, C = byColumn ? r : c, at = byColumn ? (i: number, k: number) => v[k * n + i]! : (i: number, k: number) => v[i * C + k]!;
  const M = proto ? dimsOf(proto)[1]! : 0, extra = P * 3 + M; let kind = asked; if (!kind) { const k = names?.length; kind = k && C === 4 + k + extra ? "yolo" : k && C === 5 + k + extra ? n === cells ? "yolox" : "yolo-objectness" : k ? bad(`The model has ${C} values for each place, which does not fit ${k} labels.`) : byColumn ? "yolo" : C === 85 + extra ? n === cells ? "yolox" : "yolo-objectness" : C === 84 + extra ? "yolo" : bad("The kind of model is not clear."); }
  const obj = kind !== "yolo", first = obj ? 5 : 4, K = C - first - extra; if (K < 1) bad(`${C} values for each place are too few.`); if (kind === "yolox" && n !== cells) bad(`A YOLOX model with ${fit.modelWidth} x ${fit.modelHeight} pictures has ${cells} places.`); const grid: number[] = []; if (kind === "yolox") for (const s of strides) for (let y = 0; y < Math.ceil(fit.modelHeight / s); y++) for (let x = 0; x < Math.ceil(fit.modelWidth / s); x++) grid.push(x, y, s);
  for (let i = 0; i < n; i++) {
    const ob = obj ? at(i, 4) : 1; if (ob < least) continue; let b = 0, s = -1; for (let k = 0; k < K; k++) { const q = at(i, first + k); if (q > s) { s = q; b = k; } } s *= ob; if (!(s >= least)) continue; let x = at(i, 0), y = at(i, 1), w = at(i, 2), h = at(i, 3); if (kind === "yolox") { const g = grid[3 * i + 2]!; x = (x + grid[3 * i]!) * g; y = (y + grid[3 * i + 1]!) * g; w = exp(w) * g; h = exp(h) * g; }
    const d = add(x - w / 2, y - h / 2, x + w / 2, y + h / 2, b, s); if (P) d.points = Array.from({ length: P }, (_, k) => { const q = first + K + 3 * k; return { x: (at(i, q) - fit.left) / fit.scaleX, y: (at(i, q + 1) - fit.top) / fit.scaleY, score: at(i, q + 2) }; }); if (M) d.cutout = { parts: Float32Array.from({ length: M }, (_, k) => at(i, first + K + 3 * P + k)), tensor: proto!, fit };
  }
  return removeOverlaps(out, { overlap: o.overlap ?? 0.45 });
}

/** The exact shape of a detection as a gray picture of the size of the photo: 255 inside, 0 outside, soft at the edge. Pass it to `findSubpixelContours(mask, { level: 127.5 })` for the outline. */
export function maskOf(detection: Detection): Image {
  const fn = "maskOf", c = detection?.cutout; if (!c) fail("BAD_OPTION", `${fn}: this detection has no cutout. Only models that cut things out (such as yolo-seg) have one.`); const [, M, h, w] = dimsOf(c!.tensor) as [number, number, number, number], v = c!.tensor.data as ArrayLike<number>, n = w * h, m = new Float32Array(n);
  for (let k = 0; k < M; k++) { const q = c!.parts[k]!; for (let i = 0; i < n; i++) m[i]! += q * v[k * n + i]!; } return spread(m, w, h, c!.fit, detection, 1);
}
/** Any picture-like answer (background removal, segmentation, distance) as a gray picture of the size of the photo. `index`: which layer, when there are several. `values`: "probability" (0 to 1, default) or "logits". */
export function toMask(tensor: Tensor, o: { prepared: Prepared | { fit: Fit }; index?: number; values?: "probability" | "logits" }): Image {
  const fn = "toMask"; options(fn, o ?? null as never, ["prepared", "index", "values"]); if (!isTensor(tensor)) fail("BAD_OPTION", `${fn}: expected a tensor {data, dims}, got ${show(tensor)}.`); const fit = o.prepared?.fit; if (!fit) fail("BAD_OPTION", `${fn}: prepared must be the result of toTensor.`); const d = dimsOf(tensor), h = d.at(-2)!, w = d.at(-1)!, layers = tensor.data.length / (w * h), k = int(fn, "index", o.index ?? 0, 0, max(0, layers - 1)); if (d.length < 2 || !Number.isInteger(layers)) fail("BAD_OPTION", `${fn}: the last two numbers of the shape [${d}] must be height and width.`);
  return spread(Float32Array.from({ length: w * h }, (_, i) => Number(tensor.data[k * w * h + i]!)), w, h, fit!, null, choice(fn, "values", o.values, ["probability", "logits"]) === "logits" ? 1 : 0);
}
function spread(m: Float32Array, w: number, h: number, fit: Fit, inside: Rect | null, logits: 0 | 1): Image {
  const W = fit.width, H = fit.height, data = new Uint8ClampedArray(W * H), kx = w / fit.modelWidth, ky = h / fit.modelHeight, x0 = inside ? max(0, floor(inside.x)) : 0, y0 = inside ? max(0, floor(inside.y)) : 0, x1 = inside ? min(W, Math.ceil(inside.x + inside.width)) : W, y1 = inside ? min(H, Math.ceil(inside.y + inside.height)) : H;
  for (let y = y0; y < y1; y++) { const v = min(h - 1, max(0, ((y + 0.5) * fit.scaleY + fit.top) * ky - 0.5)), b = floor(v), f = v - b, B = min(h - 1, b + 1) * w, A = b * w; for (let x = x0; x < x1; x++) { const u = min(w - 1, max(0, ((x + 0.5) * fit.scaleX + fit.left) * kx - 0.5)), a = floor(u), e = u - a, c = min(w - 1, a + 1), s = (m[A + a]! * (1 - e) + m[A + c]! * e) * (1 - f) + (m[B + a]! * (1 - e) + m[B + c]! * e) * f; data[y * W + x] = 255 * (logits ? 1 / (1 + exp(-s)) : s); } }
  return { width: W, height: H, channels: 1, data };
}

/** Results of other tools as detections: transformers.js (`object-detection`), MediaPipe (`ObjectDetector`, `FaceDetector`) and TensorFlow.js (`coco-ssd`). `width`, `height`: photo size, only needed when transformers.js was asked for `percentage: true`. */
export function fromResults(results: unknown, o: { width?: number; height?: number } = {}): Detection[] {
  const fn = "fromResults"; options(fn, o, ["width", "height"]); const a = Array.isArray(results) ? results : (results as { detections?: unknown[] })?.detections; if (!Array.isArray(a)) fail("BAD_OPTION", `${fn}: expected the list that transformers.js or coco-ssd returned, or the result of MediaPipe, got ${show(results)}.`);
  return (a as Record<string, any>[]).map((r, i) => {
    const b = r?.box, m = r?.boundingBox, t = r?.bbox, c = r?.categories?.[0]; let d: Detection;
    if (b && Number.isFinite(b.xmin)) { d = { x: b.xmin, y: b.ymin, width: b.xmax - b.xmin, height: b.ymax - b.ymin, label: String(r.label), score: r.score }; if (o.width !== undefined && o.height !== undefined && b.xmax <= 1 && b.ymax <= 1) { d.x *= o.width; d.width *= o.width; d.y *= o.height; d.height *= o.height; } }
    else if (m && Number.isFinite(m.originX)) { d = { x: m.originX, y: m.originY, width: m.width, height: m.height, label: String(c?.categoryName || c?.index || "thing"), score: c?.score ?? 1 }; if (r.keypoints?.length && o.width && o.height) d.points = r.keypoints.map((p: any) => ({ x: p.x * o.width!, y: p.y * o.height!, score: p.score ?? 1 })); }
    else if (Array.isArray(t) && t.length === 4) d = { x: t[0], y: t[1], width: t[2], height: t[3], label: String(r.class), score: r.score };
    else return fail("BAD_OPTION", `${fn}: result ${i} has neither box, boundingBox nor bbox.`); return d;
  });
}

// ---- numbers for things that move through a video ----
export interface TrackedObject extends Detection {
  /** Stays the same for one thing as long as it is followed. */
  id: number;
  /** In how many pictures it was seen. */
  seen: number;
  /** Movement in pixels per picture. */
  velocity: Point;
}
interface Track extends TrackedObject { lost: number; sure: boolean; p: number[]; v: number[]; c: number[] }
/** Gives every thing a number that stays the same from picture to picture. Call `update` with the detections of every picture. */
export class ObjectTracker {
  readonly #keep: number; readonly #hi: number; readonly #first: number; readonly #labels: boolean; #t: Track[] = []; #next = 1; #n = 0;
  /** `keep`: for how many pictures a hidden thing is remembered (default 30). `minScore`: from which score on a new thing gets a number (default 0.5; give weaker detections too, they help to follow). `confirm`: in how many pictures a thing must be seen before it is reported (default 2). `mixLabels`: a thing may change its name. */
  constructor(o: { keep?: number; minScore?: number; confirm?: number; mixLabels?: boolean } = {}) { const fn = "ObjectTracker"; options(fn, o, ["keep", "minScore", "confirm", "mixLabels"]); this.#keep = int(fn, "keep", o.keep ?? 30, 0, 100000); this.#hi = num(fn, "minScore", o.minScore ?? 0.5, 0, 1); this.#first = int(fn, "confirm", o.confirm ?? 2, 1, 1000); this.#labels = !o.mixLabels; }
  /** Returns the things seen in this picture, with their numbers. */
  update(detections: readonly Detection[]): TrackedObject[] {
    list("ObjectTracker.update", detections); this.#n++; const T = this.#t; for (const t of T) forward(t);
    const strong: Detection[] = [], weak: Detection[] = []; for (const d of detections) (d.score >= this.#hi ? strong : weak).push(d);
    const pair = (ts: Track[], ds: Detection[], least: number, wide: number): { ts: Track[]; ds: Detection[] } => {
      if (!ts.length || !ds.length) return { ts, ds }; const boxes = ts.map(t => grow(t, wide * (1 + min(1, t.lost * 0.1)))), D = ds.map(d => grow(d, wide)), cost = ts.map((t, i) => D.map((d, j) => this.#labels && t.label !== ds[j]!.label ? 9 : 1 - iou(boxes[i]!, d) * (0.7 + 0.3 * ds[j]!.score))), to = assign(cost), L: Track[] = [], used = new Set<number>();
      ts.forEach((t, i) => { const j = to[i]!; if (j >= 0 && cost[i]![j]! <= 1 - least) { used.add(j); correct(t, ds[j]!); } else L.push(t); }); return { ts: L, ds: ds.filter((_, j) => !used.has(j)) }; };
    const known = T.filter(t => t.sure), a = pair(known, strong, 0.4, 0), late = pair(a.ts.filter(t => !t.lost), weak, 0.4, 0), again = pair([...late.ts, ...a.ts.filter(t => t.lost)], a.ds, 0.3, 0.1), young = pair(T.filter(t => !t.sure), again.ds, 0.25, 0.1);
    for (const t of again.ts) t.lost++; const gone = new Set([...again.ts.filter(t => t.lost > this.#keep), ...young.ts]);
    for (const d of young.ds) if (!known.some(t => t.lost === 0 && iou(t, d) > 0.7 && t.label === d.label)) T.push(born(d, 0));
    this.#t = T.filter(t => !gone.has(t)); const out: TrackedObject[] = []; for (const t of this.#t) { if (!t.sure && (t.seen >= this.#first || this.#n === 1)) { t.sure = true; t.id = this.#next++; } if (t.sure && !t.lost) { const { lost, sure, p, v, c, ...r } = t; out.push({ ...r, velocity: { x: v[0]!, y: v[1]! } }); } } return out;
  }
}
const grow = (b: Rect, k: number): Rect => ({ x: b.x - k * b.width / 2, y: b.y - k * b.height / 2, width: b.width * (1 + k), height: b.height * (1 + k) }), mid = (d: Rect) => [d.x + d.width / 2, d.y + d.height / 2, d.width, d.height];
function born(d: Detection, id: number): Track { return { ...d, id, seen: 1, velocity: { x: 0, y: 0 }, lost: 0, sure: false, p: mid(d), v: [0, 0, 0, 0], c: [0.02, 0, 0.01] }; }
/** Kalman filter with place and speed; c = [variance of place, of both, of speed], in parts of the size, the same for all four numbers. */
function forward(t: Track): void { const [a, b, s] = t.c as [number, number, number]; for (let i = 0; i < 4; i++) { if (t.lost && i > 1) t.v[i] = 0; t.p[i]! += t.v[i]!; } t.p[2] = max(1, t.p[2]!); t.p[3] = max(1, t.p[3]!); t.c = [a + 2 * b + s + 0.0025, b + s, s + 0.00004]; put(t); }
function put(t: Track): void { const [x, y, w, h] = t.p as [number, number, number, number]; t.x = x - w / 2; t.y = y - h / 2; t.width = w; t.height = h; }
function correct(t: Track, d: Detection): void {
  const z = mid(d), [a, b, s] = t.c as [number, number, number], r = 0.0025 * (1 + 3 * (1 - d.score)), k = a / (a + r), g = b / (a + r); for (let i = 0; i < 4; i++) { const e = z[i]! - t.p[i]!; t.p[i]! += k * e; t.v[i]! += g * e; } t.c = [a * (1 - k), b * (1 - k), s - g * b]; put(t);
  t.label = d.label; t.score = d.score; t.lost = 0; t.seen++; for (const n of ["points", "cutout"] as const) if (d[n]) (t as any)[n] = d[n]; else delete t[n]; t.x = d.x; t.y = d.y; t.width = d.width; t.height = d.height;
}
/** Which row goes with which column so that the sum is smallest (Hungarian method). -1 = none. */
function assign(c: number[][]): number[] {
  const R = c.length, C = c[0]!.length, n = max(R, C), u = new Float64Array(n + 1), v = new Float64Array(n + 1), p = new Int32Array(n + 1), way = new Int32Array(n + 1), at = (i: number, j: number) => i <= R && j <= C ? min(1, c[i - 1]![j - 1]!) : 1;
  for (let i = 1; i <= n; i++) { p[0] = i; let j0 = 0; const m = new Float64Array(n + 1).fill(Infinity), used = new Uint8Array(n + 1); do { used[j0] = 1; const i0 = p[j0]!; let d = Infinity, j1 = 0; for (let j = 1; j <= n; j++) if (!used[j]) { const q = at(i0, j) - u[i0]! - v[j]!; if (q < m[j]!) { m[j] = q; way[j] = j0; } if (m[j]! < d) { d = m[j]!; j1 = j; } } for (let j = 0; j <= n; j++) if (used[j]) { u[p[j]!]! += d; v[j]! -= d; } else m[j]! -= d; j0 = j1; } while (p[j0]); do { const j1 = way[j0]!; p[j0] = p[j1]!; j0 = j1; } while (j0); }
  const out = new Array<number>(R).fill(-1); for (let j = 1; j <= C; j++) if (p[j]! >= 1 && p[j]! <= R) out[p[j]! - 1] = j - 1; return out;
}

const spot = (d: Rect, at: "bottom" | "center"): Point => ({ x: d.x + d.width / 2, y: d.y + (at === "bottom" ? d.height : d.height / 2) });
/** Counts things that cross a line. Going from its left side to its right side (seen when walking from `from` to `to`) counts as `forward`. */
export class LineCounter {
  readonly #a: Point; readonly #b: Point; readonly #at: "bottom" | "center"; readonly #band: number; #side = new Map<number, { s: number; p: Point; n: number }>(); #n = 0; forward = 0; backward = 0;
  /** `at`: which point of the box counts: "bottom" (default, the feet) or "center". `margin`: how many pixels beyond the line it must get, so that trembling does not count (default 2% of the length of the line). */
  constructor(o: { from: Point; to: Point; at?: "bottom" | "center"; margin?: number }) { const fn = "LineCounter"; options(fn, o ?? null as never, ["from", "to", "at", "margin"]); pts(fn, [o.from, o.to], 2); const l = hypot(o.to.x - o.from.x, o.to.y - o.from.y); if (!(l > 0)) fail("BAD_POINTS", `${fn}: from and to are the same point.`); this.#a = o.from; this.#b = o.to; this.#at = choice(fn, "at", o.at, ["bottom", "center"]); this.#band = num(fn, "margin", o.margin ?? l * 0.02, 0); }
  /** Returns the things that crossed just now. */
  update(objects: readonly TrackedObject[]): { id: number; direction: "forward" | "backward" }[] {
    if (!Array.isArray(objects)) fail("BAD_OPTION", `LineCounter.update: needs the result of ObjectTracker.update.`); this.#n++; const out: { id: number; direction: "forward" | "backward" }[] = [], a = this.#a, dx = this.#b.x - a.x, dy = this.#b.y - a.y, L = hypot(dx, dy), cross = (p: Point, q: Point) => (p.x * q.y - p.y * q.x);
    for (const t of objects) { if (!Number.isInteger(t?.id)) fail("BAD_OPTION", "LineCounter.update: every thing needs an id. Pass the detections through ObjectTracker first."); const p = spot(t, this.#at), s = cross({ x: dx, y: dy }, { x: p.x - a.x, y: p.y - a.y }) / L; if (Math.abs(s) <= this.#band) { const o = this.#side.get(t.id); if (o) o.n = this.#n; continue; } const o = this.#side.get(t.id), g = Math.sign(s);
      if (o && o.s !== g) { const q = { x: p.x - o.p.x, y: p.y - o.p.y }, k = cross({ x: o.p.x - a.x, y: o.p.y - a.y }, q) / cross({ x: dx, y: dy }, q); if (k >= 0 && k <= 1) { const f = g > 0; if (f) this.forward++; else this.backward++; out.push({ id: t.id, direction: f ? "forward" : "backward" }); } } this.#side.set(t.id, { s: g, p, n: this.#n }); }
    if (this.#n % 100 === 0) for (const [k, v] of this.#side) if (this.#n - v.n > 1000) this.#side.delete(k); return out;
  }
}
/** Which things are inside an area, how many came in and went out, and for how long they stayed. */
export class Zone {
  readonly #p: readonly Point[]; readonly #at: "bottom" | "center"; readonly #wait: number; #in = new Map<number, { since: number; last: number; away: number }>(); #n = 0; entered = 0; left = 0;
  /** `area`: the corners. `patience`: for how many pictures a thing may be out or unseen before it counts as gone (default 10). */
  constructor(o: { area: readonly Point[]; at?: "bottom" | "center"; patience?: number }) { const fn = "Zone"; options(fn, o ?? null as never, ["area", "at", "patience"]); pts(fn, o.area, 3); this.#p = o.area; this.#at = choice(fn, "at", o.at, ["bottom", "center"]); this.#wait = int(fn, "patience", o.patience ?? 10, 0, 100000); }
  /** `pictures`: for how many pictures the thing has been inside. */
  update(objects: readonly TrackedObject[]): { inside: { id: number; pictures: number }[]; entered: number[]; left: number[] } {
    if (!Array.isArray(objects)) fail("BAD_OPTION", `Zone.update: needs the result of ObjectTracker.update.`); this.#n++; const came: number[] = [], went: number[] = [], p = this.#p, now = new Set<number>();
    for (const t of objects) { if (!Number.isInteger(t?.id)) fail("BAD_OPTION", "Zone.update: every thing needs an id. Pass the detections through ObjectTracker first."); const q = spot(t, this.#at); let on = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const a = p[i]!, b = p[j]!; if (a.y > q.y !== b.y > q.y && q.x < (b.x - a.x) * (q.y - a.y) / (b.y - a.y) + a.x) on = !on; } if (!on) continue; now.add(t.id); const o = this.#in.get(t.id); if (o) o.last = this.#n; else { this.#in.set(t.id, { since: this.#n, last: this.#n, away: 0 }); came.push(t.id); } }
    for (const [id, o] of this.#in) if (this.#n - o.last > this.#wait) { this.#in.delete(id); went.push(id); } this.entered += came.length; this.left += went.length; return { inside: [...this.#in].filter(([id]) => now.has(id)).map(([id, o]) => ({ id, pictures: this.#n - o.since + 1 })), entered: came, left: went };
  }
}


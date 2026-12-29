// Types, errors and input checks shared by every entry point.
/** One image. `data` is row by row, 1 byte per channel. A canvas `ImageData` can be passed as is. */
export interface ImageLike {
  readonly width: number;
  readonly height: number;
  /** 1 (gray / black-and-white) or 4 (RGBA). Worked out from `data.length` when omitted. */
  readonly channels?: number;
  readonly data: Uint8Array | Uint8ClampedArray;
}
/** Images returned by this library. Plain objects: nothing to free. */
export interface Image {
  width: number;
  height: number;
  channels: 1 | 4;
  data: Uint8ClampedArray<ArrayBuffer>;
}
export interface Point { x: number; y: number }
export interface Rect { x: number; y: number; width: number; height: number }

export type ErrorCode =
  | "BAD_IMAGE" | "BAD_CHANNELS" | "BAD_OPTION" | "BAD_POINTS" | "SINGULAR_MATRIX" | "OUT_OF_MEMORY";
/** Every error thrown on purpose. Branch on `code`; `message` says what to change. */
export class LensCVError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = "LensCVError";
    this.code = code;
  }
}
/** @internal */ export const fail = (code: ErrorCode, message: string): never => { throw new LensCVError(code, message); };
/** @internal */ export const bool = (fn: string, name: string, v: boolean | undefined, d: boolean): boolean => v === undefined || typeof v === "boolean" ? v ?? d : fail("BAD_OPTION", `${fn}: ${name} must be true or false, got ${show(v)}.`);
/** @internal */ export const show = (v: unknown) => typeof v === "string" ? JSON.stringify(v) : Array.isArray(v) ? `[${v}]` : String(v);

/** @internal */ export type Src = { w: number; h: number; c: 1 | 4; d: Uint8Array | Uint8ClampedArray };

/** @internal */ export function source(fn: string, im: ImageLike, only?: 1 | 4): Src {
  if (!im || typeof im !== "object") fail("BAD_IMAGE", `${fn}: expected an image {width, height, data}, got ${show(im)}.`);
  const { width: w, height: h, data: d } = im;
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1) fail("BAD_IMAGE", `${fn}: width and height must be integers of 1 or more, got ${show(w)} x ${show(h)}.`);
  if (!(d instanceof Uint8Array || d instanceof Uint8ClampedArray)) fail("BAD_IMAGE", `${fn}: data must be a Uint8Array or Uint8ClampedArray.`);
  const c = im.channels ?? d.length / (w * h);
  if (c !== 1 && c !== 4) fail(im.channels === undefined ? "BAD_IMAGE" : "BAD_CHANNELS", im.channels === undefined
    ? `${fn}: data has ${d.length} bytes, but ${w} x ${h} needs ${w * h} (gray) or ${w * h * 4} (RGBA).`
    : `${fn}: channels must be 1 (gray) or 4 (RGBA), got ${show(c)}.`);
  if (d.length !== w * h * c) fail("BAD_IMAGE", `${fn}: data has ${d.length} bytes, but ${w} x ${h} with ${c} channel(s) needs ${w * h * c}.`);
  if (only && c !== only) fail("BAD_CHANNELS", only === 1 ? `${fn}: needs a gray image (1 channel), got RGBA. Call toGray(image) first.` : `${fn}: needs an RGBA image (4 channels), got a gray image.`);
  return { w, h, c: c as 1 | 4, d };
}
/** @internal */ export function int(fn: string, name: string, v: number, min: number, max: number, odd = false): number {
  if (!Number.isInteger(v) || v < min || v > max || (odd && v % 2 === 0)) fail("BAD_OPTION", `${fn}: ${name} must be an ${odd ? "odd " : ""}integer from ${min} to ${max}, got ${show(v)}.${odd && Number.isInteger(v) && v > min && v < max ? ` Use ${v - 1} or ${v + 1}.` : ""}`);
  return v;
}
/** @internal */ export function num(fn: string, name: string, v: number, min = -Infinity, max = Infinity): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) fail("BAD_OPTION", `${fn}: ${name} must be a number${min > -Infinity ? ` from ${min}${max < Infinity ? ` to ${max}` : ""}` : ""}, got ${show(v)}.`);
  return v;
}
/** @internal */ export function options(fn: string, o: object | undefined, known: string[]): void {
  if (o === undefined) return;
  if (!o || typeof o !== "object") fail("BAD_OPTION", `${fn}: options must be an object like { ${known[0]}: ... }, got ${show(o)}.`);
  for (const k of Object.keys(o)) if (!known.includes(k)) fail("BAD_OPTION", `${fn}: unknown option ${show(k)}. Known options: ${known.join(", ")}.`);
}
/** @internal */ export function pts(fn: string, p: readonly Point[], min: number, exact = false): void {
  if (!Array.isArray(p) || (exact ? p.length !== min : p.length < min)) fail("BAD_POINTS", `${fn}: needs ${exact ? "exactly" : "at least"} ${min} point(s) like [{x, y}], got ${Array.isArray(p) ? p.length : show(p)}.`);
  p.forEach((q, i) => { if (!q || !Number.isFinite(q.x) || !Number.isFinite(q.y)) fail("BAD_POINTS", `${fn}: point ${i} must be {x, y} with finite numbers.`); });
}

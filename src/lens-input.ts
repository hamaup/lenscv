import { fail, int, num, show } from "./base.js";

/** How one camera (at one zoom setting) turns the scene into a picture. Plain numbers: save it as JSON and use it again. */
export interface Lens {
  /** Size of the pictures it belongs to. */
  width: number; height: number;
  /** Focal length in pixels, sideways and up-down. */
  fx: number; fy: number;
  /** Where the middle of the lens is in the picture. */
  cx: number; cy: number;
  /** Bending: [k1, k2, p1, p2, k3], the same meaning and order as in OpenCV. */
  distortion: readonly [number, number, number, number, number];
}

export type L9 = number[]; // fx fy cx cy k1 k2 p1 p2 k3
export function lensOf(fn: string, l: Lens): L9 {
  if (!l || typeof l !== "object" || !Array.isArray(l.distortion) || l.distortion.length !== 5) fail("BAD_OPTION", `${fn}: lens must be {width, height, fx, fy, cx, cy, distortion: [k1, k2, p1, p2, k3]}, got ${show(l)}.`);
  int(fn, "lens.width", l.width, 1, 65535); int(fn, "lens.height", l.height, 1, 65535);
  for (const k of ["fx", "fy"] as const) num(fn, `lens.${k}`, l[k], 1e-3, 1e7);
  for (const k of ["cx", "cy"] as const) num(fn, `lens.${k}`, l[k]);
  l.distortion.forEach((v, i) => num(fn, `lens.distortion[${i}]`, v));
  return [l.fx, l.fy, l.cx, l.cy, ...l.distortion];
}


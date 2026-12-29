import { type V2 } from "./fit.js";
export type V3 = [number, number, number];
/** Where a thing is, seen from the camera (x to the right, y down, z away from the camera). */
export interface Pose {
    /** 3x3 matrix, row by row: turns a point on the thing into the directions of the camera. */
    rotation: number[];
    /** Where the point (0, 0) of the thing is. */
    position: {
        x: number;
        y: number;
        z: number;
    };
    /** How far the thing is tilted away from facing the camera, in degrees. */
    tilt: number;
    /** Typical distance (RMS, in pixels) between the points given and where this pose puts them. */
    error: number;
}
export declare function distort(l: number[], x: number, y: number): V2;
/** Largest radius up to which the formula still grows outward. Beyond it the picture would fold back on itself. */
export declare function reach(l: number[]): number;
/** From a pixel to the direction (x/z, y/z). null outside what the lens can describe. */
export declare function undistortOne(l: number[], far: number, u: number, v: number): V2 | null;
export declare const cross: (a: V3, b: V3) => V3;
export declare const unit: (a: V3) => V3;
export declare const mul: (a: number[], b: number[]) => number[];
export declare function turn(w: ArrayLike<number>, o?: number): number[];
interface View {
    object: readonly V2[];
    image: readonly V2[];
}
export declare function planePose(l: number[], object: readonly V2[], image: readonly V2[]): Pose | null;
export declare function calibrateViews(views: readonly View[], w: number, h: number, terms: number): {
    lens: number[];
    error: number;
    errors: number[];
    poses: Pose[];
    focal: number;
} | null;
export {};

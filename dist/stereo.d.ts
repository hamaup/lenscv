import { type Image, type ImageLike, type Point } from "./base.js";
import { type Lens } from "./lens-input.js";
export { LensCVError } from "./base.js";
export type { ErrorCode, Image, ImageLike, Point } from "./base.js";
export type { Lens } from "./lens-input.js";
export interface Point3 {
    x: number;
    y: number;
    z: number;
}
/** Where a camera stands. A point p of the scene is at `rotation * p + position` seen from the camera (x right, y down, z away from it). */
export interface Place {
    rotation: number[];
    position: Point3;
}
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
    warnings: {
        code: PoseWarningCode;
        message: string;
    }[];
}
/**
 * Where the camera stood, from points whose place in the scene is known (4 or more, 6 or more is better, not all on one line).
 * `maxError`: how many pixels a point may be off before it is left out (default 0.5% of the picture width).
 */
export declare function cameraPosition(o: {
    scene: readonly Point3[];
    image: readonly Point[];
    lens: Lens;
    maxError?: number;
}): CameraPosition;
/**
 * How the second camera stands to the first one, from the same points in both photos (6 or more, 20 or more is better; wrong pairs are found and left out). Take them from `match` of lenscv/features.
 * The place of the first camera is the origin. The distance between the cameras cannot be known from photos alone: `position` has length 1. Multiply it by the real distance to get real sizes.
 */
export declare function relativePose(o: {
    first: readonly Point[];
    second: readonly Point[];
    lens: Lens;
    secondLens?: Lens;
    maxError?: number;
}): RelativePose;
export interface View extends Place {
    lens: Lens;
}
export interface ScenePoint extends Point3 {
    /** Typical distance (RMS, in pixels) between where the photos show it and where it would be. */
    error: number;
    /** Angle in degrees between the sight lines. Below 2 the distance is uncertain. */
    angle: number;
}
/** Places in the scene of points seen by two or more cameras. `points[i][k]`: point k in the photo of camera i. null where the lines do not meet in front of the cameras. */
export declare function triangulate(views: readonly View[], points: readonly (readonly Point[])[]): (ScenePoint | null)[];
export declare const distance: (a: Point3, b: Point3) => number;
export interface DepthMap {
    width: number;
    height: number;
    /** For each pixel of the left picture, how many pixels further left the right picture shows it. Large = near. NaN = not known (hidden from one camera, or nothing to compare). */
    data: Float32Array<ArrayBuffer>;
    /** Share of the pixels with an answer. */
    known: number;
}
export interface Rectified {
    left: Image;
    right: Image;
    /** The lens of both new pictures (no bending). */
    lens: Lens;
    /** Distance between the cameras, in the unit of `position`. */
    baseline: number;
    /** Turns directions of the left camera into directions of the new pictures. */
    rotation: number[];
}
/** The point that `depth` found at pixel (x, y) of the left picture of `rectify`, in the unit of the baseline (x right, y down, z away). null where nothing is known. */
export declare function pointAt(map: DepthMap, pair: Pick<Rectified, "lens" | "baseline">, x: number, y: number): Point3 | null;
export type SceneWarningCode = "TOO_CLOSE" | "HIGH_ERROR" | "UNCERTAIN" | "LENS_GUESSED";
export interface MarkedPhoto {
    /** The four corners of the sheet (or card) in this photo, in order around it, from `findSheet` or marked by hand. Any corner may come first. */
    corners: readonly Point[];
    /** The same names mean the same points in every photo. A point must be marked in two or more photos. */
    points: Readonly<Record<string, Point>>;
}
export interface MeasuredPoint extends ScenePoint {
    uncertainty: number;
}
export interface MeasuredScene {
    /** x and y along the sheet from its first corner, z = height above the sheet, in the unit of the sheet. Use `distance(points.a, points.b)`. */
    points: Record<string, MeasuredPoint>;
    lens: Lens;
    cameras: CameraPosition[];
    /** Typical distance (RMS, in pixels) between the marks and where they would be. */
    error: number;
    reliable: boolean;
    warnings: {
        code: SceneWarningCode;
        message: string;
    }[];
}
/**
 * Real places of points, also above the sheet, from two or more photos of the same unmoved scene with a sheet or card of known size in it. Take the photos from different sides (20 to 60 degrees apart), with the same camera and zoom.
 * Without `lens` the focal length is worked out from the sheet: this needs photos taken at a slant.
 */
export declare function measureScene(o: {
    photos: readonly MarkedPhoto[];
    width: number;
    height: number;
    sheet: {
        width: number;
        height: number;
    };
    lens?: Lens;
}): MeasuredScene;
export declare class Stereo {
    #private;
    /** Turn both photos so that the same thing is on the same row in both. `second`: how the second camera stands to the first (from `relativePose`, or measured). The second camera must stand to the right of the first. */
    rectify(first: ImageLike, second: ImageLike, o: {
        lens: Lens;
        secondLens?: Lens;
        second: Place;
    }): Rectified;
    /**
     * How far away everything is, from two pictures taken side by side and lined up with `rectify` (the same thing is on the same row in both).
     * `min`, `range`: which shifts to look for, in pixels (default 0 and 1/8 of the width, at least 64). `strict`: 0 gives more answers, 1 fewer but surer ones (default 0.5).
     */
    depth(left: ImageLike, right: ImageLike, o?: {
        min?: number;
        range?: number;
        strict?: number;
    }): DepthMap;
}
/** Load the part for several photos. Call it once and keep the result. */
export declare function loadStereo(): Promise<Stereo>;

import { type ImageLike, type Point } from "./base.js";
export { LensCVError } from "./base.js";
export type { ErrorCode, Image, ImageLike, Point } from "./base.js";
/** Marks of one picture: places that can be recognized again when the picture is turned, larger, smaller or brighter. */
export interface Marks {
    width: number;
    height: number;
    count: number;
    /** x, y, size and angle (radians) of each mark, strongest first. */
    points: Float32Array<ArrayBuffer>;
    /** 128 numbers for each mark that describe what is around it. */
    descriptors: Uint8Array<ArrayBuffer>;
}
export interface Match {
    from: Point;
    to: Point;
}
export interface FoundObject {
    /** Where the corners of the reference picture are in the photo: top-left, top-right, bottom-right, bottom-left of the reference. */
    corners: [Point, Point, Point, Point];
    center: Point;
    /** Turn against the reference in degrees, -180 to 180. Positive = clockwise on screen. */
    angle: number;
    /** Size against the reference: 0.5 = half as wide. */
    scale: number;
    /** 3x3 matrix from the reference to the photo. */
    matrix: number[];
    /** How much of the reference is really seen there, 0 to 1. Lower when something covers it. */
    score: number;
    /** Number of marks that agree. */
    matches: number;
}
export interface FoundOutline {
    /** Index in the outlines that were passed. */
    index: number;
    /** Mean gap between the two outlines after turning and scaling, as a fraction of the size (square root of the area). 0 = same. */
    difference: number;
    center: Point;
    angle: number;
    scale: number;
    mirrored: boolean;
}
/** The 3x3 matrix that maps `from` to `to`, even when many of the pairs are wrong. `tolerance` in pixels. `used`: indexes of the pairs that fit. null when no matrix fits. */
export declare function fitPerspective(matches: readonly Match[], o?: {
    tolerance?: number;
}): {
    matrix: number[];
    used: number[];
} | null;
/** Compare outlines (from `findSubpixelContours` or `findContours`) with one reference outline. Turn, size and place do not matter. Best first. */
export declare function matchOutlines(outlines: readonly (readonly Point[])[], reference: readonly Point[], o?: {
    maxDifference?: number;
    scale?: readonly [number, number];
    mirrored?: boolean;
}): FoundOutline[];
/**
 * Sort outlines into kinds without any reference: things of the same shape and size go together. Use it to count mixed parts. The largest group comes first.
 * `sizeTolerance`: how much the sizes in one group may differ (default 0.1). `sameSize: false` puts large and small ones of one shape together.
 */
export declare function groupOutlines(outlines: readonly (readonly Point[])[], o?: {
    maxDifference?: number;
    sizeTolerance?: number;
    sameSize?: boolean;
    mirrored?: boolean;
}): {
    count: number;
    members: number[];
    example: number;
}[];
export declare class Features {
    #private;
    /** Find marks. `max`: how many of the strongest to keep (default 2000). `contrast`: lower finds weaker ones (default 0.03). Keep the result when you search the same picture often. */
    detect(image: ImageLike, o?: {
        max?: number;
        contrast?: number;
    }): Marks;
    /** Pairs of marks that look alike in two pictures. `ratio`: smaller = stricter (default 0.8). Some pairs are always wrong: pass them to `fitPerspective`. */
    match(from: Marks, to: Marks, o?: {
        ratio?: number;
    }): Match[];
    /**
     * Find a printed, flat thing (label, logo, page, package) in a photo, at any turn and size, also several times.
     * `reference`: a picture of only that thing, seen straight on. Plain parts without a printed pattern: use `matchOutlines` or `groupOutlines`.
     * `minScore`: 0 to 1, lower also accepts things that are mostly covered (default 0.65). Things that share most of their design can still be mixed up.
     */
    findObjects(image: ImageLike, reference: ImageLike, o?: {
        max?: number;
        minScore?: number;
    }): FoundObject[];
    /** The 3x3 matrix that lays `image` over `reference` (two photos of the same flat scene). Use it with `warpPerspective`, for example before `difference`. null when they do not show the same. */
    align(image: ImageLike, reference: ImageLike): {
        matrix: number[];
        matches: number;
    } | null;
}
/** Load the part that finds things again. Call it once and keep the result. */
export declare function loadFeatures(): Promise<Features>;

import { type Image, type ImageLike, type Point, type Rect } from "./base.js";
export { LensCVError } from "./base.js";
export type { ErrorCode, Image, ImageLike, Point, Rect } from "./base.js";
/** One picture of a video, made ready by `frame`: gray, with smaller and smaller copies. */
export interface Frame {
    width: number;
    height: number; /** @internal */
    data: Uint8Array<ArrayBuffer>; /** @internal */
    sizes: number[]; /** @internal */
    starts: number[]; /** @internal */
    levels?: number;
}
export interface TrackedPoint extends Point {
    /** false: the point left the picture, or nothing there can be followed. */
    ok: boolean;
    /** Mean brightness difference (0 to 255) between the old and the new surroundings. High = probably wrong or covered. */
    difference: number;
}
/** How the whole picture moved between two frames. */
export interface CameraMotion {
    /** Movement of the middle of the picture, in pixels. */
    dx: number;
    dy: number;
    /** Turn in degrees, positive = clockwise on screen, and size (1 = same). */
    angle: number;
    scale: number;
    /** Share of the points that agree, 0 to 1. */
    confidence: number;
    width: number;
    height: number;
}
export declare class Motion {
    /** Make a picture ready. All functions also take plain images, but when a picture is used twice (now as the new one, next as the old one) preparing it once saves time. */
    frame(image: ImageLike | Frame): Frame;
    /** Points that are easy to follow (corners and spots), strongest first. */
    goodPoints(image: ImageLike | Frame, o?: {
        max?: number;
        minDistance?: number;
        quality?: number;
        inside?: Rect;
    }): Point[];
    /** Where points of the picture `from` are in the picture `to` (a moment later). `window`: size of the surroundings that are compared (odd, 5 to 33, default 21). */
    trackPoints(from: ImageLike | Frame, to: ImageLike | Frame, points: readonly Point[], o?: {
        window?: number;
        guess?: readonly Point[];
    }): TrackedPoint[];
    /** How the camera moved between two pictures. Things that move by themselves are ignored as long as most of the picture stands still. null when it cannot tell. */
    motionBetween(from: ImageLike | Frame, to: ImageLike | Frame): CameraMotion | null;
    /** Follow one thing. `box`: where it is in this first picture. Then call `update` with every next picture. */
    follow(image: ImageLike | Frame, start: Rect): Tracker;
    /** Find what moves in front of a camera that stands still. Call `update` with every picture. */
    watch(o?: {
        sensitivity?: number;
        memory?: number;
    }): MotionDetector;
}
export interface Tracked {
    /** Where the thing is. While `found` is false: where it was last seen. */
    box: Rect;
    found: boolean;
    /** How much it looks like before, up to 1. */
    score: number;
}
/** Follows one thing. Made by `motion.follow(image, box)`. */
export declare class Tracker {
    #private;
    update(image: ImageLike | Frame): Tracked;
}
export interface Moved {
    /** 255 where something moved, 0 elsewhere. Pass it to `components` to get boxes. */
    mask: Image;
    /** Share of the picture that moved, 0 to 1. */
    share: number;
    /** false while it is still learning what the empty scene looks like (the first pictures), and when nearly everything changed (the camera moved, a light went on). */
    ready: boolean;
}
/** Finds what moves in front of a fixed camera. Made by `motion.watch()`. */
export declare class MotionDetector {
    #private;
    update(image: ImageLike | Frame): Moved;
}
/**
 * Take the shake out of a recorded video. `motions`: the results of `motionBetween` for picture 0 to 1, 1 to 2, ... (null counts as no motion).
 * Returns one 3x3 matrix for each picture (one more than motions): use it with `warpPerspective`. Slow, wanted movement stays.
 * `smooth`: over how many pictures (default 15 before and after). `maxZoom`: how much the picture may be enlarged so that no black edges show (default 1.15).
 */
export declare function steady(motions: readonly (CameraMotion | null)[], o?: {
    smooth?: number;
    maxZoom?: number;
}): {
    matrices: number[][];
    zoom: number;
};
/** The same for a live camera: only the past is known, so the picture trails slow movement a little. Call `next` with each result of `motionBetween`. */
export declare class LiveSteady {
    #private;
    constructor(o?: {
        smooth?: number;
        zoom?: number;
    });
    /** Matrix for the newest picture. */
    next(m: CameraMotion | null): number[];
}
/** Load the part for videos. Call it once and keep the result. */
export declare function loadMotion(): Promise<Motion>;

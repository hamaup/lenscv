import { type Image, type ImageLike, type Point } from "./base.js";
import { type Board } from "./board.js";
import { type Pose } from "./lens.js";
import { type Lens } from "./lens-input.js";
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
    views: {
        error: number;
        pose: Pose;
    }[];
    /** How sure `fx` and `fy` are, in percent (one standard deviation). */
    focalUncertainty: number;
    /** false when there is any warning. */
    reliable: boolean;
    warnings: {
        code: CalibrationWarningCode;
        message: string;
        view?: number;
    }[];
}
/** The same lens for pictures of another size (same camera, same proportions, only shrunk or enlarged). */
export declare function scaleLens(lens: Lens, o: {
    width: number;
    height: number;
}): Lens;
/** Where points of the photo would be without the bending. The result uses the same focal length and middle (`fit: "same"` of `undistort`). */
export declare function undistortPoints(points: readonly Point[], lens: Lens): Point[];
/** The opposite of `undistortPoints`. */
export declare function distortPoints(points: readonly Point[], lens: Lens): Point[];
/**
 * Work out the lens from photos of a flat chessboard, seen from different sides. Use 10 or more photos, tilt the board 20 to 45 degrees in different directions, and let it reach the edges of the picture.
 * `square`: side of one square, in any unit. The distances in `views` come out in that unit.
 * `terms`: 2 (default) or 3 numbers for the bending along the radius. Take 3 only for wide lenses with many photos.
 */
export declare function calibrate(boards: readonly Board[], o: {
    width: number;
    height: number;
    square?: number;
    terms?: 2 | 3;
}): Calibration;
/**
 * Where a flat thing is, seen from the camera. `object`: points on the thing (x, y in your unit), `image`: the same points in the photo, 4 or more.
 * Works for a photo that is not straightened. For one that is, pass the `lens` that `undistort` returned.
 */
export declare function estimatePose(o: {
    object: readonly Point[];
    image: readonly Point[];
    lens: Lens;
}): Pose;
export declare class Camera {
    #private;
    /**
     * Find a chessboard and its inner corners (where four squares meet), with sub-pixel precision. null when there is none.
     * Leave out `columns` and `rows` to take whatever board is there; give both (numbers of inner corners, not of squares) to accept only that board.
     * Corners are row by row, starting near the top-left of the photo.
     */
    findBoard(image: ImageLike, o?: {
        columns?: number;
        rows?: number;
    }): Board | null;
    /**
     * Straighten the bending of the lens: lines that are straight in reality become straight in the picture.
     * `fit: "same"` (default) keeps the scale in the middle, so a wide lens loses some of the edges. `fit: "all"` shrinks the picture so that nothing is lost; use it before `measureOnSheet`.
     * `outside`: what to put where the photo has nothing: `"black"` (0, default for "same") or `"edge"`, which goes on with the color of the nearest edge (default for "all", so that no false dark border appears).
     * The returned `lens` belongs to the new picture and has no bending.
     */
    undistort(image: ImageLike, lens: Lens, o?: {
        fit?: "same" | "all";
        outside?: "black" | "edge";
    }): Image & {
        lens: Lens;
    };
}
/** Load the camera part. Call it once and keep the result. */
export declare function loadCamera(): Promise<Camera>;

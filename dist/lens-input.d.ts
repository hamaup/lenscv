/** How one camera (at one zoom setting) turns the scene into a picture. Plain numbers: save it as JSON and use it again. */
export interface Lens {
    /** Size of the pictures it belongs to. */
    width: number;
    height: number;
    /** Focal length in pixels, sideways and up-down. */
    fx: number;
    fy: number;
    /** Where the middle of the lens is in the picture. */
    cx: number;
    cy: number;
    /** Bending: [k1, k2, p1, p2, k3], the same meaning and order as in OpenCV. */
    distortion: readonly [number, number, number, number, number];
}
export type L9 = number[];
export declare function lensOf(fn: string, l: Lens): L9;

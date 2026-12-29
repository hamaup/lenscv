import type { Image, LensCV, ImageLike, Point } from "./index.js";
export type WarningCode = "SHEET_NOT_FOUND" | "SHEET_SHAPE" | "SHEET_NOT_FLAT" | "TOO_DARK" | "TOO_BRIGHT" | "LOW_RESOLUTION" | "LIGHT_TOO_UNEVEN" | "PARTS_UNCLEAR" | "SIZE_UNCERTAIN" | "PART_AT_EDGE" | "RULER_NOT_FOUND" | "RULER_UNCLEAR";
export interface MeasureWarning {
    code: WarningCode;
    /** What is wrong and what to do about it. */
    message: string;
    /** Index in `parts`, when the warning is about one part. */
    part?: number;
}
export interface MeasuredPart {
    /** Long and short side of the smallest rectangle around the part, in the unit of `sheet`. */
    length: number;
    breadth: number;
    /** Holes are not subtracted: the area inside the outer outline, and the length of that outline. */
    area: number;
    perimeter: number;
    /** Direction of the long side on the sheet in degrees, -90 < angle <= 90. */
    angle: number;
    /** Position on the sheet, from its top-left corner. */
    center: Point;
    /** How much length and breadth could be off because the edge is soft or shaded. Not a guarantee. */
    uncertainty: number;
    /** Corners of the rectangle and the outline, in pixels of the image you passed in, for drawing on top of it. */
    corners: Point[];
    outline: Point[];
}
export interface Measurement {
    parts: MeasuredPart[];
    /** Corners of the sheet in the image, clockwise. null when no sheet was found. */
    sheet: Point[] | null;
    /** Problems that may make the numbers wrong. Show them to the user. */
    warnings: MeasureWarning[];
    /** true when there are no warnings. Do not use the sizes without checking when this is false. */
    reliable: boolean;
    /** With `ruler`: index in `parts` of the card, or null when it was not found and nothing was corrected. */
    ruler?: number | null;
}
export declare const WHITE = 200;
export declare function flattenLight(cv: LensCV, image: ImageLike, o?: {
    size?: number;
}, same?: number): Image & {
    darkest: number;
    brightest: number;
};
export declare function findSheet(cv: LensCV, image: ImageLike, o?: {
    aspect?: number;
}): {
    corners: [Point, Point, Point, Point];
    aspect: number;
    flatness: number;
    cut: boolean;
    bow: number;
} | null;
export interface MeasureOptions {
    sheet: {
        width: number;
        height: number;
    };
    minArea?: number;
    /** "card": a bank card or ID card (85.6 x 54.0 mm, ISO 7810 ID-1) lies on the sheet, and `sheet` is in mm. All sizes are corrected by it, which removes most of the error of a sheet that does not lie flat. Put it next to the parts. */
    ruler?: "card";
}
export declare function measureOnSheet(cv: LensCV, image: ImageLike, o: MeasureOptions): Measurement;

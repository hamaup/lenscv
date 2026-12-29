import { type Measurement, type MeasureOptions } from "./measure.js";
import { type ImageLike, type Image, type Point, type Rect } from "./base.js";
export { LensCVError } from "./base.js";
export type { ImageLike, Image, Point, Rect, ErrorCode } from "./base.js";
export type { MeasuredPart, Measurement, MeasureOptions, MeasureWarning, WarningCode } from "./measure.js";
/** 3x3 matrix, row by row: [a,b,c, d,e,f, g,h,i]. */
export type Matrix3 = readonly number[];
export interface Component extends Rect {
    /** Value of this part's pixels in `labels` (1, 2, ...). */
    label: number;
    /** Number of pixels. */
    area: number;
    /** Mean position of the pixels. */
    centroid: Point;
}
export interface Contour {
    /** Centers of the border pixels, in order. The last point connects back to the first. */
    points: Point[];
    /** true: border of a hole. false: outer border of a white area. */
    hole: boolean;
    /** Index (in the returned array) of the contour directly around this one, or -1. */
    parent: number;
}
export interface RotatedRect {
    center: Point;
    /** Long side. */
    length: number;
    /** Short side. */
    breadth: number;
    /** Direction of the long side in degrees, -90 < angle <= 90. Positive = clockwise on screen. */
    angle: number;
    /** The four corners, in order around the rectangle. */
    corners: [Point, Point, Point, Point];
}
export declare class LensCV {
    #private;
    /** RGBA to gray (0.299 R + 0.587 G + 0.114 B). Alpha is ignored. A gray image is copied. */
    toGray(image: ImageLike): Image;
    /**
     * Change the size. `method: "bilinear"` (default) is for enlarging or small changes.
     * `method: "area"` averages all covered pixels: use it to shrink, above all to less than half, so that fine detail does not turn jagged.
     */
    resize(image: ImageLike, options_: {
        width: number;
        height: number;
        method?: "bilinear" | "area";
    }): Image;
    /** Smooth the image. `size` is the odd window width; `sigma` 0 or omitted picks one from `size`. */
    gaussianBlur(image: ImageLike, o?: {
        size?: number;
        sigma?: number;
    }): Image;
    /** Remove specks while keeping edges. `size` is 3 (default) or 5. */
    medianBlur(image: ImageLike, o?: {
        size?: 3 | 5;
    }): Image;
    /**
     * Gray to black-and-white: pixels brighter than `value` become 255, the rest 0.
     * `value: "otsu"` (default) picks the value automatically. The result also has the `value` used and
     * `level`, to pass to `findSubpixelContours` for measuring sizes: with "otsu" the brightness halfway between the typical dark and the typical bright pixel, with your own `value` just above that value.
     */
    threshold(image: ImageLike, o?: {
        value?: number | "otsu";
        invert?: boolean;
    }): Image & {
        value: number;
        level: number;
    };
    /** Black-and-white for uneven lighting (`size` must be odd, 3 to 255): a pixel becomes 255 when it is brighter than (mean of its size x size neighborhood - offset). */
    adaptiveThreshold(image: ImageLike, o?: {
        size?: number;
        offset?: number;
        invert?: boolean;
    }): Image;
    /** Grow / shrink bright areas with a rectangle. open = remove small white specks, close = fill small black gaps. `size` must be odd (default 3). */
    morphology(image: ImageLike, o: {
        operation: "erode" | "dilate" | "open" | "close";
        size?: number | {
            width: number;
            height: number;
        };
    }): Image;
    /** Thin edge lines (255 on 0). Changes stronger than `high` start a line; `low` or more continue it. */
    canny(image: ImageLike, o: {
        low: number;
        high: number;
    }): Image;
    /** Find and count connected non-zero areas (diagonal neighbors count as connected). `labels` tells which part each pixel belongs to (0 = background). */
    components(image: ImageLike): {
        components: Component[];
        labels: Int32Array<ArrayBuffer>;
    };
    /**
     * Outlines of non-zero areas and of the holes in them.
     * `mode: "external"` (default) returns only the outermost outlines, "all" also holes and what is inside them.
     * `simplify` (default true) drops points in the middle of straight runs.
     */
    findContours(image: ImageLike, o?: {
        mode?: "external" | "all";
        simplify?: boolean;
    }): Contour[];
    /**
     * Outlines at an exact brightness, placed between pixels (sub-pixel). Use this for measuring sizes: no rounding to whole pixels, so `minAreaRect` and `measureContour` give true sizes in pixels.
     * `level` is the brightness of the border, normally `threshold(image).level`. Blur a noisy image first. Outside the image counts as 0.
     */
    findSubpixelContours(image: ImageLike, o: {
        level: number;
    }): {
        points: Point[];
        hole: boolean;
    }[];
    /** Move pixels by a 3x3 matrix that maps input positions to output positions. Areas outside the input become 0. */
    warpPerspective(image: ImageLike, o: {
        matrix: Matrix3;
        width: number;
        height: number;
    }): Image;
    /**
     * Even out the light on a photo of dark things on bright paper: the paper becomes 200 everywhere and the things keep their relative darkness. Use it before `threshold`.
     * `size`: pixels, a bit more than the short side of the largest thing (default 40% of the shorter image side). Best with only the paper in the image. A whole photo works too while the sheet fills about half of it or more; a stretch of table wider than `size` becomes as bright as paper.
     * `darkest` / `brightest` tell how bright the paper was. Below 45, or a ratio under 0.28, results are not reliable.
     */
    flattenLight(image: ImageLike, o?: {
        size?: number;
    }): Image & {
        darkest: number;
        brightest: number;
    };
    /**
     * Find a sheet of paper on a darker background, also when the light is uneven. Returns its corners (top-left, top-right, bottom-right, bottom-left) with sub-pixel precision, or null.
     * `aspect` (width / height of the paper, either way round) helps to pick the right shape. The returned `aspect` is the estimated real one, `flatness` how far the edges are from straight, as a fraction of their length, and `cut` is true when the edges seem to go on past the corners, as when a shadow hides part of the sheet.
     */
    findSheet(image: ImageLike, o?: {
        aspect?: number;
    }): {
        corners: [Point, Point, Point, Point];
        aspect: number;
        flatness: number;
        cut: boolean;
        bow: number;
    } | null;
    /**
     * Measure dark, flat things lying on a sheet of paper of known size, from one photo taken at an angle. All sizes are in the unit of `sheet`.
     * Corrects perspective and uneven light. When it cannot be sure, it says so in `warnings` and `reliable` is false. Always check that.
     * It cannot notice: a wrong paper of the same proportions (A3, A4, A5 and B5 are alike), a sharp shadow almost as dark as the part, a shiny rim almost as bright as the paper,
     * things less than about 10% darker than the paper, and thickness (tall things look larger from the side). Use the whole photo, not a cropped one.
     * `minArea`: smaller things are ignored (default about 10 mm2 on A4).
     */
    measureOnSheet(image: ImageLike, o: MeasureOptions): Measurement;
    /**
     * How different two images of the same size are, pixel by pixel: 0 = same, 255 = black against white. For RGBA the largest of the R, G, B differences; alpha is ignored.
     * `tolerance: n` (default 0) forgives shifts of up to n pixels, so that a slightly moved photo or differently smoothed text does not light up along every edge.
     */
    difference(a: ImageLike, b: ImageLike, o?: {
        tolerance?: number;
    }): Image;
    /**
     * Find a color: pixels inside all ranges become 255, the rest 0. Ranges are [from, to], ends included.
     * `hue` in degrees (0 red, 60 yellow, 120 green, 180 cyan, 240 blue, 300 magenta); [340, 20] goes through 0 and finds reds. `saturation` 0 (gray) to 1 (pure), `value` 0 (black) to 1 (bright).
     * Grays and near-black have no reliable hue, so with `hue` given, saturation defaults to [0.25, 1] and value to [0.2, 1]; otherwise both default to [0, 1].
     */
    colorMask(image: ImageLike, o: {
        hue?: readonly [number, number];
        saturation?: readonly [number, number];
        value?: readonly [number, number];
    }): Image;
    /**
     * How well `template` matches at every position: 1 = same pattern, 0 = unrelated, -1 = inverted. Brightness and contrast changes do not matter.
     * `data[y * width + x]` is the score with the template's top-left corner at (x, y). RGBA compares R, G and B; alpha is ignored. Most callers want `findTemplate`.
     */
    matchTemplate(image: ImageLike, template: ImageLike): {
        width: number;
        height: number;
        data: Float32Array<ArrayBuffer>;
    };
    /**
     * Find every place that looks like `template`, best match first. Works when brightness differs, but size and direction must be the same (for templates up to about 64 pixels, 3% or 2 degrees off is usually fine; larger or finer ones allow less).
     * `minScore` (default 0.9): lower finds more, higher is stricter. `max` limits how many are returned. Two results never overlap by more than half in both directions.
     */
    findTemplate(image: ImageLike, template: ImageLike, o?: {
        minScore?: number;
        max?: number;
    }): (Rect & {
        score: number;
    })[];
}
/** Get the library ready. Works in browsers, workers and Node; needs no extra files. */
export declare function load(): Promise<LensCV>;
/** Make an RGBA `ImageData` for `context.putImageData(...)`. Browser only. */
export declare function toImageData(image: ImageLike): ImageData;
/**
 * Area, perimeter, center of area and bounding box of a closed outline. Everything is measured between the points themselves:
 * a white square of 10 x 10 pixels is 9 x 9 with `findContours` (centers of the border pixels) and 10 x 10 with `findSubpixelContours`.
 */
export declare function measureContour(points: readonly Point[]): {
    area: number;
    perimeter: number;
    centroid: Point;
    bounds: Rect;
};
/** Fewer points for a closed outline, at most `tolerance` pixels away from it (Douglas-Peucker). A sheet of paper gives 4 points. */
export declare function approxPolygon(points: readonly Point[], o: {
    tolerance: number;
}): Point[];
/** Smallest rectangle (any angle) around the points. Measured between the points themselves: exact for `findSubpixelContours`; with `findContours` areas come out one pixel short and holes one pixel long. */
export declare function minAreaRect(points: readonly Point[]): RotatedRect;
/** Put the 4 corners of a sheet in the order top-left, top-right, bottom-right, bottom-left (as seen in the image). */
export declare function orderCorners(points: readonly Point[]): [Point, Point, Point, Point];
/** Matrix that moves the 4 points `from` onto the 4 points `to`, for `warpPerspective` and `transformPoints`. Same order in both lists. */
export declare function perspectiveTransform(from: readonly Point[], to: readonly Point[]): number[];
/** Apply a 3x3 matrix to points. */
export declare function transformPoints(points: readonly Point[], matrix: Matrix3): Point[];

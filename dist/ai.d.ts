import { type Image, type ImageLike, type Point, type Rect } from "./base.js";
export { LensCVError } from "./base.js";
export type { ErrorCode, Image, ImageLike, Point, Rect } from "./base.js";
/** A thing a model found. The box is in pixels of the photo. */
export interface Detection extends Rect {
    /** Name, or the number as text when no `labels` were given. */
    label: string;
    /** 0 to 1. */
    score: number;
    /** For models that find body points and the like. */
    points?: {
        x: number;
        y: number;
        score: number;
    }[];
    /** For models that cut things out: pass the detection to `maskOf`. */
    cutout?: Cutout;
}
/** What `maskOf` needs from the model. Pass it on as it is. */ export interface Cutout {
    parts: Float32Array;
    tensor: Tensor;
    fit: Fit;
}
/** What runtimes such as ONNX Runtime Web give and take. */
export interface Tensor {
    data: ArrayLike<number | bigint>;
    dims?: readonly number[];
    shape?: readonly number[];
}
/** How the photo was laid into the model's picture. */
export interface Fit {
    width: number;
    height: number; /** Model picture size. */
    modelWidth: number;
    modelHeight: number;
    scaleX: number;
    scaleY: number;
    left: number;
    top: number;
}
export interface Prepared {
    data: Float32Array<ArrayBuffer> | Uint8Array<ArrayBuffer>; /** For example [1, 3, 640, 640]. */
    dims: number[];
    fit: Fit;
}
export interface TensorOptions {
    /** The size the model wants. */
    width: number;
    height: number;
    /** "pad" (default) keeps the proportions and fills the rest, "stretch" does not keep them, "crop" keeps them and cuts the edges off. */
    fit?: "pad" | "stretch" | "crop";
    /** Where the photo lies when padded: "center" (default) or "corner" (top left). */
    place?: "center" | "corner";
    /** Gray value (0 to 255) of the filled rest, default 114. */
    fill?: number;
    layout?: "nchw" | "nhwc";
    order?: "rgb" | "bgr";
    type?: "float32" | "uint8";
    /** Each value becomes (value * scale - mean) / std. Defaults: 1/255, 0, 1. */
    scale?: number;
    mean?: number | readonly number[];
    std?: number | readonly number[];
}
/** Make a photo ready for a model. The result fits `new ort.Tensor("float32", r.data, r.dims)`. Pass the result on to `readDetections`, so that the boxes come back in pixels of the photo. */
export declare function toTensor(image: ImageLike, o: TensorOptions): Prepared;
/** Of boxes that lie over each other by more than `overlap` (0 to 1, default 0.45), keep only the surest. `acrossLabels`: also when the names differ. Returns the surest first. */
export declare function removeOverlaps<T extends Detection>(detections: readonly T[], o?: {
    overlap?: number;
    acrossLabels?: boolean;
}): T[];
export type ModelFormat = "yolo" | "yolo-objectness" | "yolox" | "boxes" | "detr" | "rt-detr";
export interface ReadOptions {
    /** The result of `toTensor` (or its `fit`). */
    prepared: Prepared | {
        fit: Fit;
    };
    /** Usually found out from the shape. "yolo": v8, v9, 11. "yolo-objectness": v5, v7. "yolox". "boxes": rows of x1, y1, x2, y2, score, label (v10, 26, and models that already removed overlaps). "detr", "rt-detr": scores and boxes apart. */
    format?: ModelFormat;
    /** Names in the order of the model. */
    labels?: readonly string[];
    /** Default 0.25. */
    minScore?: number;
    /** Default 0.45; not used for "boxes" and DETR, which have no doubles. */
    overlap?: number;
    /** How many points each thing has (17 for the usual body models). */
    points?: number;
}
/** The model's answer as detections in pixels of the photo, surest first. `output`: one tensor, or all of them as the runtime returned them ({name: tensor}). */
export declare function readDetections(output: Tensor | readonly Tensor[] | Readonly<Record<string, Tensor>>, o: ReadOptions): Detection[];
/** The exact shape of a detection as a gray picture of the size of the photo: 255 inside, 0 outside, soft at the edge. Pass it to `findSubpixelContours(mask, { level: 127.5 })` for the outline. */
export declare function maskOf(detection: Detection): Image;
/** Any picture-like answer (background removal, segmentation, distance) as a gray picture of the size of the photo. `index`: which layer, when there are several. `values`: "probability" (0 to 1, default) or "logits". */
export declare function toMask(tensor: Tensor, o: {
    prepared: Prepared | {
        fit: Fit;
    };
    index?: number;
    values?: "probability" | "logits";
}): Image;
/** Results of other tools as detections: transformers.js (`object-detection`), MediaPipe (`ObjectDetector`, `FaceDetector`) and TensorFlow.js (`coco-ssd`). `width`, `height`: photo size, only needed when transformers.js was asked for `percentage: true`. */
export declare function fromResults(results: unknown, o?: {
    width?: number;
    height?: number;
}): Detection[];
export interface TrackedObject extends Detection {
    /** Stays the same for one thing as long as it is followed. */
    id: number;
    /** In how many pictures it was seen. */
    seen: number;
    /** Movement in pixels per picture. */
    velocity: Point;
}
/** Gives every thing a number that stays the same from picture to picture. Call `update` with the detections of every picture. */
export declare class ObjectTracker {
    #private;
    /** `keep`: for how many pictures a hidden thing is remembered (default 30). `minScore`: from which score on a new thing gets a number (default 0.5; give weaker detections too, they help to follow). `confirm`: in how many pictures a thing must be seen before it is reported (default 2). `mixLabels`: a thing may change its name. */
    constructor(o?: {
        keep?: number;
        minScore?: number;
        confirm?: number;
        mixLabels?: boolean;
    });
    /** Returns the things seen in this picture, with their numbers. */
    update(detections: readonly Detection[]): TrackedObject[];
}
/** Counts things that cross a line. Going from its left side to its right side (seen when walking from `from` to `to`) counts as `forward`. */
export declare class LineCounter {
    #private;
    forward: number;
    backward: number;
    /** `at`: which point of the box counts: "bottom" (default, the feet) or "center". `margin`: how many pixels beyond the line it must get, so that trembling does not count (default 2% of the length of the line). */
    constructor(o: {
        from: Point;
        to: Point;
        at?: "bottom" | "center";
        margin?: number;
    });
    /** Returns the things that crossed just now. */
    update(objects: readonly TrackedObject[]): {
        id: number;
        direction: "forward" | "backward";
    }[];
}
/** Which things are inside an area, how many came in and went out, and for how long they stayed. */
export declare class Zone {
    #private;
    entered: number;
    left: number;
    /** `area`: the corners. `patience`: for how many pictures a thing may be out or unseen before it counts as gone (default 10). */
    constructor(o: {
        area: readonly Point[];
        at?: "bottom" | "center";
        patience?: number;
    });
    /** `pictures`: for how many pictures the thing has been inside. */
    update(objects: readonly TrackedObject[]): {
        inside: {
            id: number;
            pictures: number;
        }[];
        entered: number[];
        left: number[];
    };
}

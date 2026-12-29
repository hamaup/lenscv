/** One image. `data` is row by row, 1 byte per channel. A canvas `ImageData` can be passed as is. */
export interface ImageLike {
    readonly width: number;
    readonly height: number;
    /** 1 (gray / black-and-white) or 4 (RGBA). Worked out from `data.length` when omitted. */
    readonly channels?: number;
    readonly data: Uint8Array | Uint8ClampedArray;
}
/** Images returned by this library. Plain objects: nothing to free. */
export interface Image {
    width: number;
    height: number;
    channels: 1 | 4;
    data: Uint8ClampedArray<ArrayBuffer>;
}
export interface Point {
    x: number;
    y: number;
}
export interface Rect {
    x: number;
    y: number;
    width: number;
    height: number;
}
export type ErrorCode = "BAD_IMAGE" | "BAD_CHANNELS" | "BAD_OPTION" | "BAD_POINTS" | "SINGULAR_MATRIX" | "OUT_OF_MEMORY";
/** Every error thrown on purpose. Branch on `code`; `message` says what to change. */
export declare class LensCVError extends Error {
    readonly code: ErrorCode;
    constructor(code: ErrorCode, message: string);
}

import type { Point } from "./base.js";
export interface Board {
    /** Inner corners per row / per column (one less than the number of squares). */
    columns: number;
    rows: number;
    /** The inner corners, row by row. */
    points: Point[];
}
export declare function boardIn(d: ArrayLike<number>, w: number, h: number, ch: number, columns?: number, rows?: number): Board | null;

export type V2 = [number, number];
/** Solve A x = b for a symmetric positive matrix (n x n, row by row). Changes A and b. false when it cannot be solved. */
export declare function solve(A: Float64Array, b: Float64Array, n: number): boolean;
/** Best 3x3 perspective matrix from many points. */
export declare function homography(from: readonly V2[], to: readonly V2[]): number[] | null;
/** Turn, size and shift [a, b, tx, ty] (x' = a x - b y + tx, y' = b x + a y + ty) that most pairs agree with, and which pairs those are. */
export declare function similarity(A: readonly V2[], B: readonly V2[], tol: number): {
    m: [number, number, number, number];
    used: number[];
} | null;
